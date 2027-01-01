import type { Env } from "./env";

/**
 * Email is the one external dependency of the connect flow. Resend is enough:
 * one POST with the six-digit code. Without `RESEND_API_KEY`, localhost returns
 * the code in the API response instead (the CLI prints it), and any other host
 * answers `not_configured` rather than pretending it sent mail.
 */

export async function sendConnectCode(env: Env, to: string, code: string, ttlMinutes: number): Promise<boolean> {
  if (!env.RESEND_API_KEY) return false;

  const from = env.EMAIL_FROM?.trim() || "Artifacts <onboarding@resend.dev>";
  const text = [
    `Your Artifacts connect code is ${code}.`,
    "",
    `It expires in ${ttlMinutes} minutes. If you did not ask to connect, ignore this email — nobody can use the code without your inbox.`,
  ].join("\n");

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from, to, subject: `Your Artifacts connect code: ${code}`, text }),
    });
    if (!response.ok) {
      console.error("resend error", response.status, await response.text().catch(() => ""));
      return false;
    }
    return true;
  } catch (error) {
    console.error("resend request failed", error);
    return false;
  }
}
