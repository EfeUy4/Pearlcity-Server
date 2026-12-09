import nodemailer, { type Transporter } from "nodemailer";
import { describeError } from "../errors";

const DEFAULT_HOST = "smtp.hostinger.com";
const DEFAULT_PORT = 465;
const DEFAULT_FROM = "frontdesk@pearl-itcity.com";

// Hostinger mailbox passwords are sometimes stored with quotes in .env files.
function clean(value: string | undefined) {
	return value?.trim().replace(/^['"]|['"]$/g, "");
}

function smtpHost() {
	return clean(process.env.SMTP_HOST) || DEFAULT_HOST;
}

function smtpPort() {
	const port = Number(clean(process.env.SMTP_PORT));
	return Number.isInteger(port) && port > 0 ? port : DEFAULT_PORT;
}

// 465 is implicit TLS, 587 is STARTTLS. Keep them in sync unless overridden.
function smtpSecure() {
	const explicit = clean(process.env.SMTP_SECURE);
	if (explicit) return explicit === "true" || explicit === "1";
	return smtpPort() === 465;
}

/**
 * The envelope sender must be an address the authenticated mailbox is allowed
 * to send as. Defaults to the SMTP user, which Hostinger always accepts.
 */
export function smtpFrom() {
	return clean(process.env.SMTP_FROM) || clean(process.env.SMTP_USER) || DEFAULT_FROM;
}

export type SmtpConfig = {
	host: string;
	port: number;
	secure: boolean;
	from: string;
	hasCredentials: boolean;
};

export function smtpConfig(): SmtpConfig {
	return {
		host: smtpHost(),
		port: smtpPort(),
		secure: smtpSecure(),
		from: smtpFrom(),
		hasCredentials: Boolean(clean(process.env.SMTP_USER) && clean(process.env.SMTP_PASS)),
	};
}

let transporter: Transporter | undefined;

/**
 * Built lazily so a missing environment variable surfaces as a normal request
 * error instead of crashing the whole function at import time.
 *
 * `pool` is intentionally disabled: Vercel pauses idle instances, which leaves
 * pooled sockets half-open and makes the next send hang until it times out.
 */
export function getTransporter(): Transporter {
	if (transporter) return transporter;

	const user = clean(process.env.SMTP_USER);
	const pass = clean(process.env.SMTP_PASS);

	if (!user || !pass) {
		const error = new Error("SMTP_USER and SMTP_PASS environment variables are required.");
		(error as NodeJS.ErrnoException).code = "EMISSINGCONFIG";
		throw error;
	}

	transporter = nodemailer.createTransport({
		host: smtpHost(),
		port: smtpPort(),
		secure: smtpSecure(),
		auth: { user, pass },
		// Deliberately not pooled (`pool: true`): Vercel pauses idle instances and
		// pooled sockets are dead when the instance resumes.
		connectionTimeout: 10_000,
		greetingTimeout: 10_000,
		socketTimeout: 20_000,
		dnsTimeout: 5_000,
		tls: { minVersion: "TLSv1.2" },
	});

	return transporter;
}

export function closeTransporter() {
	transporter?.close();
	transporter = undefined;
}

export type VerifyResult = {
	ok: boolean;
	code?: string;
	message?: string;
	durationMs: number;
};

/**
 * Runs the SMTP handshake + AUTH once. Never throws, so it is safe to call from
 * a health check on a serverless runtime.
 */
export async function verifyTransporter(): Promise<VerifyResult> {
	const started = Date.now();

	try {
		await getTransporter().verify();
		return { ok: true, durationMs: Date.now() - started };
	} catch (error) {
		const { code, message } = describeError(error);
		return { ok: false, code, message, durationMs: Date.now() - started };
	}
}
