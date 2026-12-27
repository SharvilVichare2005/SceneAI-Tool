import { existsSync } from "node:fs";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getCACertificates } from "node:tls";
import nodemailer from "nodemailer";
import { z } from "zod";

export type Purpose = "verify" | "magic" | "reset";
const actions = {
  verify: ["Verify your SceneAI account", "Verify email"],
  magic: ["Your SceneAI sign-in code", "Sign in to SceneAI"],
  reset: ["Reset your SceneAI password", "Reset password"],
};
export function renderMail(
  origin: string,
  purpose: Purpose,
  token: string,
  code: string,
) {
  const [subject, label] = actions[purpose];
  const url = new URL("/login", origin);
  url.hash = purpose + "=" + encodeURIComponent(token);
  const text =
    subject +
    "\n\n" +
    url.href +
    "\n\nOne-time code: " +
    code +
    "\nExpires in 30 minutes. Do not share this message. If you didn't request it, ignore this email.";
  const html = `<div style="max-width:480px;margin:auto;font:16px/1.5 Arial,sans-serif;color:#14213b">
 <div style="background:#101c33;color:#63efd9;padding:18px 24px;font-size:21px;font-weight:bold">SceneAI</div>
 <div style="border:1px solid #dce3ee;padding:24px">
 <h2 style="margin-top:0">${subject}</h2>
 <p>Enter this one-time code in SceneAI or open the link on the computer running the app.</p>
 <p style="font: bold 30px monospace;letter-spacing:6px">${code}</p>
 <a href="${url.href}" style="display:inline-block;background:#2456cb;color:white;border-radius:7px;padding:12px 18px;text-decoration:none">${label}</a>
 <p>Both expire in 30 minutes. Using either one invalidates the other.</p>
 <p style="font-size:13px;color:#596b83">Do not forward this email or share the code. If you didn't request it, you can ignore this message.</p></div></div>`;
  return { subject, text, html };
}

type Env = Record<string, string | undefined>;
function settingsFile() {
  return join(
    process.env.SCENE_AUTH_DIR || join(process.cwd(), "..", ".scene-auth"),
    "smtp.windows",
  );
}
function windowsSender(env: Env) {
  return (
    process.platform === "win32" &&
    !env.SCENE_SMTP_URL &&
    !env.SMTP_HOST &&
    !env.SMTP_PASS &&
    !env.SMTP_USER &&
    !env.SMTP_FROM &&
    !env.SCENE_MAIL_FROM &&
    !env.SMTP_PORT &&
    existsSync(settingsFile())
  );
}
async function readSender(): Promise<Env> {
  if (!windowsSender(process.env)) return process.env;
  const command = [
    "$env:PSModulePath=Join-Path $PSHOME Modules",
    "$ErrorActionPreference='Stop'",
    "$cipher=Get-Content -LiteralPath $env:SCENE_CONFIG_FILE -Raw",
    "$secret=ConvertTo-SecureString $cipher.Trim()",
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8",
    "[Console]::Write(([System.Net.NetworkCredential]::new('', $secret)).Password)",
  ].join(";");
  const { stdout } = await promisify(execFile)(
    join(
      process.env.SystemRoot || "C:/Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    ),
    ["-NoProfile", "-NonInteractive", "-Command", command],
    {
      windowsHide: true,
      timeout: 10000,
      env: { ...process.env, SCENE_CONFIG_FILE: settingsFile() },
    },
  );
  return JSON.parse(stdout.replace(/^\uFEFF/, ""));
}
export function previewMode(env: Env = process.env) {
  return (
    env.SCENE_MAIL_MODE === "preview" ||
    (!env.SCENE_MAIL_MODE &&
      !windowsSender(env) &&
      !env.SCENE_SMTP_URL &&
      !env.SMTP_HOST &&
      !env.SMTP_USER &&
      !env.SMTP_FROM &&
      !env.SMTP_PASS &&
      !env.SMTP_PORT &&
      !env.SCENE_MAIL_FROM)
  );
}
export function smtpConfig(env: Env = process.env) {
  const url = env.SCENE_SMTP_URL ? new URL(env.SCENE_SMTP_URL) : null;
  if (url && !["smtp:", "smtps:"].includes(url.protocol))
    throw Error("Invalid SMTP protocol");
  const host = url ? url.hostname : env.SMTP_HOST;
  const port = Number(
    url
      ? url.port || (url.protocol === "smtps:" ? 465 : 587)
      : env.SMTP_PORT || 587,
  );
  const secure = port === 465 || url?.protocol === "smtps:";
  const user = url ? decodeURIComponent(url.username) : env.SMTP_USER;
  const pass = url ? decodeURIComponent(url.password) : env.SMTP_PASS;
  const from = env.SCENE_MAIL_FROM || env.SMTP_FROM;
  if (
    !host ||
    !user ||
    !pass ||
    !from ||
    !z.email().safeParse(from).success ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw Error("Incomplete SMTP settings");
  return {
    from,
    options: {
      host,
      port,
      secure,
      requireTLS: !secure,
      ...(process.platform === "win32"
        ? {
            tls: {
              ca: [
                ...getCACertificates("default"),
                ...getCACertificates("system"),
              ],
            },
          }
        : {}),
      auth: { user, pass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      disableFileAccess: true,
      disableUrlAccess: true,
    },
  };
}
export async function sendVerification(
  to: string,
  message: ReturnType<typeof renderMail>,
) {
  const { from, options } = smtpConfig(await readSender());
  const transport = nodemailer.createTransport(options);
  const result = await transport.sendMail({
    from: { name: "SceneAI", address: from },
    to: { name: "", address: to },
    ...message,
  });
  if (!result.accepted.length) throw Error("SMTP rejected recipient");
}
