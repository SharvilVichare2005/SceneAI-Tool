import { smtpConfig } from "../lib/verificationMail.ts";
import nodemailer from "nodemailer";
import { createInterface } from "node:readline";
import { randomInt } from "node:crypto";

const input = createInterface({ input: process.stdin });
const lines = input[Symbol.asyncIterator]();
try {
  const { from, options } = smtpConfig(
    JSON.parse(
      Buffer.from((await lines.next()).value, "base64").toString("utf8"),
    ),
  );
  const transport = nodemailer.createTransport(options);
  await transport.verify();
  const code = String(randomInt(100000, 1000000));
  const result = await transport.sendMail({
    from: { name: "SceneAI", address: from },
    to: { name: "", address: from },
    subject: "Verify your SceneAI sender",
    text:
      "Your SceneAI sender verification code is " +
      code +
      ". Enter it in the local setup window within 5 minutes. Do not share this code.",
  });
  if (!result.accepted.length) throw Error("Rejected recipient");
  console.log("SENT");
  const timer = setTimeout(() => process.exit(1), 300000);
  const reply = (await lines.next()).value;
  clearTimeout(timer);
  if (reply !== code) throw Error("Wrong code");
} catch (err) {
  console.log(
    ["EAUTH", "ETIMEDOUT", "ECONNECTION", "ESOCKET", "EENVELOPE"].includes(
      err.code,
    )
      ? err.code
      : "FAILED",
  );
  process.exitCode = 1;
} finally {
  input.close();
  process.stdin.unref?.();
}
