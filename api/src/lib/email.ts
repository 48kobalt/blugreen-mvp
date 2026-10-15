import { EmailClient } from '@azure/communication-email';
import { config } from './config.js';

export interface Email {
  to: string[];
  subject: string;
  text: string;
}

/** Sends one email; resolves true when it was handed off, false when email is not set up. */
export type Mailer = (email: Email) => Promise<boolean>;

let client: EmailClient | undefined;

// Azure Communication Services Email. The connection string is a Key Vault reference in Azure.
const acsMailer: Mailer = async (email) => {
  const { acsConnectionString, sender } = config().email;
  if (!acsConnectionString || !sender) {
    console.warn(`Email not configured; would have sent "${email.subject}" to ${email.to.join(', ')}`);
    return false;
  }
  client ??= new EmailClient(acsConnectionString);
  const poller = await client.beginSend({
    senderAddress: sender,
    recipients: { to: email.to.map((address) => ({ address })) },
    // Plain text only, so nothing a user typed can turn into markup.
    content: { subject: email.subject, plainText: email.text },
  });
  const result = await poller.pollUntilDone();
  if (result.status !== 'Succeeded') throw new Error(`Email ${result.id} ended ${result.status}`);
  return true;
};

let mailer: Mailer = acsMailer;

/** Tests capture email instead of sending it. */
export function setMailerForTests(m: Mailer | undefined): void {
  mailer = m ?? acsMailer;
}

/** Sends, logging instead of throwing: a failed email never fails the request that caused it. */
export async function sendEmail(email: Email): Promise<boolean> {
  if (email.to.length === 0) return false;
  try {
    return await mailer(email);
  } catch (err) {
    console.error(`Sending "${email.subject}" failed`, err);
    return false;
  }
}
