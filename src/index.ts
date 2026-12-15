import dotenv from "dotenv";

// Local development only. On Vercel the variables come from project settings.
dotenv.config();

import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { waitUntil } from "@vercel/functions";
import { describeError } from "./errors";
import { smtpConfig, verifyTransporter, type VerifyResult } from "./services/emailConfig";
import {
	contactUsMail,
	newsletterMail,
	registerCourseFeedbackMail,
	registerCourseMail,
} from "./services/emailService";

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.disable("x-powered-by");
app.use(cors());
app.use(express.json({ limit: "100kb" }));

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function missingFields(fields: Record<string, unknown>) {
	return Object.entries(fields)
		.filter(([, value]) => value === undefined || value === null || String(value).trim() === "")
		.map(([key]) => key);
}

function badRequest(res: Response, message: string) {
	res.status(400).json({ message });
}

function fail(res: Response, route: string, error: unknown) {
	const { code, message } = describeError(error);
	console.error(`[${route}] ${code ?? "ERROR"}: ${message}`);
	res.status(500).json({ message: "Failed to send email", code });
}

// Default route
app.get("/", (_req: Request, res: Response) => {
	res.json({ status: "ok", service: "pearlcity-server" });
});

// Health / SMTP diagnostics. `?verify=1` performs a real SMTP handshake.
// Set HEALTH_TOKEN to require `?token=...` on the verify call.
let lastVerify: { at: number; result: VerifyResult } | undefined;
const VERIFY_TTL_MS = 60_000;

app.get("/api/health", async (req: Request, res: Response) => {
	const config = smtpConfig();

	if (req.query.verify !== "1") {
		res.json({ ok: true, uptimeSeconds: Math.round(process.uptime()), smtp: config });
		return;
	}

	const token = process.env.HEALTH_TOKEN;
	if (token && req.query.token !== token) {
		res.status(401).json({ message: "Unauthorized" });
		return;
	}

	if (lastVerify && Date.now() - lastVerify.at < VERIFY_TTL_MS) {
		res.status(lastVerify.result.ok ? 200 : 503).json({
			ok: lastVerify.result.ok,
			smtp: config,
			verify: lastVerify.result,
			cached: true,
		});
		return;
	}

	const result = await verifyTransporter();
	lastVerify = { at: Date.now(), result };

	res.status(result.ok ? 200 : 503).json({ ok: result.ok, smtp: config, verify: result });
});

// Contact mail route
app.post("/api/contact-us", async (req: Request, res: Response) => {
	const { email, name, subject, message } = req.body ?? {};

	const missing = missingFields({ email, name, subject, message });
	if (missing.length) return badRequest(res, `Missing required fields: ${missing.join(", ")}`);
	if (!EMAIL_PATTERN.test(String(email).trim())) return badRequest(res, "Invalid email address");

	try {
		await contactUsMail(email, name, subject, message);
		res.status(200).json({ message: "Mail sent successfully." });
	} catch (error) {
		fail(res, "contact-us", error);
	}
});

// Register course route
app.post("/api/register-course", async (req: Request, res: Response) => {
	const body = req.body ?? {};

	const missing = missingFields({ fullName: body.fullName, email: body.email, courseId: body.courseId });
	if (missing.length) return badRequest(res, `Missing required fields: ${missing.join(", ")}`);
	if (!EMAIL_PATTERN.test(String(body.email).trim())) return badRequest(res, "Invalid email address");

	try {
		await registerCourseMail({
			fullName: body.fullName,
			email: body.email,
			phone: body.phone ?? "",
			courseId: body.courseId,
			experience: body.experience ?? "",
			laptop: body.laptop ?? "",
			about: body.about ?? "",
			hearAbout: Array.isArray(body.hearAbout) ? body.hearAbout : [],
			paymentOption: body.paymentOption ?? "",
			agreeToTerms: Boolean(body.agreeToTerms),
		});
	} catch (error) {
		fail(res, "register-course", error);
		return;
	}

	// The team has been notified at this point. The confirmation mail is sent
	// after the response so a slow SMTP session cannot stall the request (which
	// shows up in the browser as net::ERR_TIMED_OUT). `waitUntil` keeps the
	// function alive on Vercel until the send settles.
	const confirmation = registerCourseFeedbackMail(body.fullName, body.email, body.courseId).catch((error) => {
		const { code, message } = describeError(error);
		console.error(`[register-course] confirmation mail failed ${code ?? ""}: ${message}`);
	});

	if (process.env.VERCEL) waitUntil(confirmation);

	res.status(200).json({ message: "Registration received. A confirmation email has been sent." });
});

// Newsletter subscription route
app.post("/api/newsletter-sub", async (req: Request, res: Response) => {
	const email = req.body?.email;

	if (!email || !String(email).trim()) return badRequest(res, "Missing required fields: email");
	if (!EMAIL_PATTERN.test(String(email).trim())) return badRequest(res, "Invalid email address");

	try {
		await newsletterMail(email);
		res.status(200).json({ message: "Mail sent successfully." });
	} catch (error) {
		fail(res, "newsletter-sub", error);
	}
});

app.use((_req: Request, res: Response) => {
	res.status(404).json({ message: "Not found" });
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
	const isParseError =
		error instanceof SyntaxError || (error as { type?: string } | undefined)?.type === "entity.parse.failed";

	if (isParseError) {
		badRequest(res, "Invalid JSON body");
		return;
	}

	const { code, message } = describeError(error);
	console.error(`[unhandled] ${code ?? "ERROR"}: ${message}`);
	res.status(500).json({ message: "Internal server error" });
});

// Vercel imports the app and handles requests itself; only listen locally.
if (!process.env.VERCEL) {
	app.listen(PORT, () => {
		console.log(`Listening on port ${PORT}`);
		console.log(`SMTP target: ${smtpConfig().host}:${smtpConfig().port} (secure: ${smtpConfig().secure})`);
	});
}

export default app;
