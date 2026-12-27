"""Run after a local-mode web build using the server Python environment.
All messages stay inside a temporary loopback SMTP server."""
import base64
import datetime as dt
import http.cookiejar
import ipaddress
import json
import os
import re
import secrets
import socket
import socketserver
import ssl
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
from email import policy
from email.parser import BytesParser
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa

messages = []
password = secrets.token_hex(16)
sender = "sender@example.test"
address = "sample@example.test"
origin = "http://127.0.0.1:3159"


class Mailbox(socketserver.StreamRequestHandler):
    def handle(self):
        def reply(line):
            self.wfile.write((line + "\r\n").encode())

        reply("220 test ESMTP")
        authenticated = False
        encrypted = False
        while raw := self.rfile.readline():
            line = raw.decode().strip()
            if line.startswith("EHLO"):
                reply("250-localhost")
                reply("250 AUTH PLAIN" if encrypted else "250 STARTTLS")
            elif line == "STARTTLS" and not encrypted:
                reply("220 ready")
                self.connection=tls.wrap_socket(self.connection, server_side=True)
                self.rfile=self.connection.makefile("rb")
                self.wfile=self.connection.makefile("wb",buffering=0)
                encrypted=True
            elif encrypted and line.startswith("AUTH PLAIN "):
                authenticated = base64.b64decode(line[11:]) == ("\0" + sender + "\0" + password).encode()
                reply("235 ok" if authenticated else "535 rejected")
            elif line.startswith("MAIL FROM:") and authenticated:
                reply("250 ok")
            elif line.startswith("RCPT TO:") and authenticated:
                reply("250 ok" if address in line or sender in line else "550 rejected")
            elif line == "DATA" and authenticated:
                reply("354 ready")
                chunks = []
                while chunk := self.rfile.readline():
                    if chunk == b".\r\n":
                        break
                    chunks.append(chunk)
                messages.append(BytesParser(policy=policy.default).parsebytes(b"".join(chunks)))
                reply("250 queued")
            elif line == "QUIT":
                reply("221 bye")
                return
            else:
                reply("500 unexpected")


def run():
    client = urllib.request.OpenerDirector()
    client.add_handler(urllib.request.HTTPHandler())
    client.add_handler(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def request(op, status=200, **fields):
        req = urllib.request.Request(origin + "/api/local-auth", json.dumps(dict(op=op, **fields)).encode(),
                                     {"Origin": origin, "X-Scene": "local", "Content-Type": "application/json"})
        try:
            response = client.open(req, timeout=25)
        except urllib.error.HTTPError as exc:
            response = exc
        assert response.status == status, (op, response.status)
        return json.load(response)

    def message(purpose):
        mail = messages[-1]
        assert mail["To"].addresses[0].addr_spec == address
        assert mail["From"].addresses[0].addr_spec == sender
        text = mail.get_body(("plain",)).get_content()
        html = mail.get_body(("html",)).get_content()
        link = re.search(r"/login#" + purpose + r"=([\w-]{43})", text)[1]
        code = re.search(r"One-time code: (\d{6})", text)[1]
        assert link in html and code in html
        return link, code

    creds = dict(email=address, password=secrets.token_urlsafe(20))
    assert not request("signup", **creds)["preview"]
    link, code = message("verify")
    request("resend", **creds)
    assert len(messages) == 1
    request("verify", email=address, code=code)
    request("verify", 410, link=link)
    request("logout")
    request("login", **creds)
    request("logout")
    request("magic", email=address)
    link, code = message("magic")
    request("verify", link=link)
    request("verify", 410, email=address, code=code)
    request("logout")
    request("reset", email=address)
    link, code = message("reset")
    new = secrets.token_urlsafe(20)
    request("change", email=address, password=new, code=code)
    request("logout")
    request("login", 401, **creds)
    request("login", email=address, password=new)
    request("signup", 503, email="rejected@example.test", password=new)
    assert len(messages) == 3
    assert not (folder / "mail").exists()
    print("PASS: TLS + SMTP auth, verification, resend cooldown, magic link, OTP, reset, replay and recipient rejection")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp, socketserver.TCPServer(("127.0.0.1", 0), Mailbox) as smtp:
        folder = Path(tmp)
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "localhost")])
        now = dt.datetime.now(dt.timezone.utc)
        ca_key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
        ca_name=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,"SceneAI temporary SMTP test CA")])
        ca=(x509.CertificateBuilder().subject_name(ca_name).issuer_name(ca_name).public_key(ca_key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(minutes=5))
            .not_valid_after(now+dt.timedelta(hours=1))
            .add_extension(x509.BasicConstraints(ca=True,path_length=0),True)
            .sign(ca_key,hashes.SHA256()))
        root=folder/"root.pem"
        root.write_bytes(ca.public_bytes(serialization.Encoding.PEM))
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(ca_name).public_key(key.public_key())
                .serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(minutes=5))
                .not_valid_after(now+dt.timedelta(hours=1))
                .add_extension(x509.BasicConstraints(ca=False,path_length=None),True)
                .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), False)
                .sign(ca_key, hashes.SHA256()))
        public = folder / "cert.pem"
        private = folder / "key.pem"
        public.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
        private.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(public, private)
        threading.Thread(target=smtp.serve_forever, daemon=True).start()
        env = dict(os.environ, SCENE_AUTH_DIR=tmp, SCENE_MAIL_MODE="smtp", SCENE_MAIL_FROM=sender,
                   NODE_EXTRA_CA_CERTS=str(root), SCENE_SMTP_URL="",SMTP_HOST="127.0.0.1",SMTP_PORT=str(smtp.server_address[1]), SMTP_USER=sender,SMTP_PASS=password,SMTP_FROM=sender)
        # Exercise the same inbox confirmation used by the interactive setup.
        settings={k:env[k] for k in ("SMTP_HOST","SMTP_USER","SMTP_PASS","SMTP_FROM","SMTP_PORT")}
        with subprocess.Popen(["node","--disable-warning=MODULE_TYPELESS_PACKAGE_JSON","scripts/check-smtp.mjs"],
                              cwd=Path(__file__).resolve().parents[1],env=env,stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE,text=True) as setup:
            setup.stdin.write(base64.b64encode(json.dumps(settings).encode()).decode()+"\n")
            setup.stdin.flush()
            assert setup.stdout.readline().strip()=="SENT"
            confirmation=messages.pop().get_body(("plain",)).get_content()
            setup.stdin.write(re.search(r"code is (\d{6})",confirmation)[1]+"\n")
            setup.stdin.flush()
            assert setup.wait(timeout=10)==0
        if os.name == "nt":
            config={k:env.pop(k) for k in ("SMTP_HOST","SMTP_USER","SMTP_PASS","SMTP_FROM","SMTP_PORT")}
            env["SCENE_MAIL_FROM"]=""
            # Exercise the encrypted settings path with disposable, loopback-only credentials.
            subprocess.run(["powershell.exe","-NoProfile","-NonInteractive","-Command",
                "$env:PSModulePath=Join-Path $PSHOME Modules;$ErrorActionPreference='Stop';$s=ConvertTo-SecureString ([Console]::ReadLine()) -AsPlainText -Force;[IO.File]::WriteAllText((Join-Path $env:SCENE_AUTH_DIR 'smtp.windows'),(ConvertFrom-SecureString $s))"],
                env=env,input=json.dumps(config)+"\n",text=True,check=True)
        server = subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3159"],
                                  cwd=Path(__file__).resolve().parents[1], env=env)
        try:
            for _ in range(60):
                if server.poll() is not None:
                    raise RuntimeError("Test server failed to start")
                try:
                    with socket.create_connection(("127.0.0.1",3159),timeout=2):
                        pass
                    break
                except OSError:
                    time.sleep(.25)
            run()
        finally:
            server.terminate()
            server.wait(timeout=10)
            smtp.shutdown()
