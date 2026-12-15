import { emailTemplate } from "./emailTemplate";
import { getTransporter, smtpFrom } from "./emailConfig";
import { describeError } from "../errors";

const RETRIES = 2;
const RETRY_DELAY_MS = 400;

// Keep SMTP work well inside the function duration, even on a cold start.
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function text(value: unknown, max = 4000) {
	return String(value ?? "")
		.trim()
		.slice(0, max);
}

function clean(value: string | undefined) {
	return value?.trim().replace(/^['"]|['"]$/g, "");
}

function escapeHtml(value: unknown, max = 4000) {
	return text(value, max)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

// Prevent header injection (CR/LF in names or subjects).
function header(value: unknown, max = 200) {
	return text(value, max).replace(/[\r\n]+/g, " ");
}

function address(value: unknown) {
	return text(value, 320).replace(/[\r\n\s]+/g, "");
}

// Nodemailer's Address type requires a name, so fall back to a bare address.
function mailbox(name: unknown, addr: string) {
	const safeName = header(name, 120);
	return safeName ? { name: safeName, address: addr } : addr;
}

const sendMailWithRetry = async (mailData: Parameters<ReturnType<typeof getTransporter>["sendMail"]>[0]) => {
	let lastError: unknown;

	for (let attempt = 1; attempt <= RETRIES; attempt++) {
		try {
			return await getTransporter().sendMail(mailData);
		} catch (error) {
			lastError = error;
			const { code, message } = describeError(error);
			console.error(`sendMail failed (attempt ${attempt}/${RETRIES})`, code ?? "", message);

			if (attempt < RETRIES) await delay(RETRY_DELAY_MS * attempt);
		}
	}

	throw lastError;
};

function formatCourseName(courseId: string) {
	const map: Record<string, string> = {
		"frontend-development": "Frontend Development",
		"backend-development": "Backend Development",
		"fullstack-development": "Fullstack Development",
		"cloud-fundamentals": "Cloud-Fundamentals",
		"graphic-design": "Graphic Design",
		"ui-ux-design": "UI/UX Design",
	};
	return map[courseId] || "Tech";
}

// Real mail domain. Overridable so a domain change never needs a code change.
function mailDomain() {
	return clean(process.env.MAIL_DOMAIN) || "pearlcityhub.com";
}

function inbox(local: string) {
	return `${local}@${mailDomain()}`;
}

const COURSE_INBOX: Record<string, string> = {
	"frontend-development": "frontend",
	"backend-development": "backend",
	"fullstack-development": "fullstack",
	"graphic-design": "graphic.design",
	"ui-ux-design": "graphic.design",
	"cloud-fundamentals": "frontdesk",
};

function emailPreference(courseId: string) {
	return inbox(COURSE_INBOX[courseId] || "frontdesk");
}

function contactInbox() {
	return clean(process.env.CONTACT_TO) || inbox("info");
}

// Contact Us Mail
export async function contactUsMail(email: string, name: string, subject: string, message: string) {
	const bodyContent = `
      <p>New message from</p>
      <p><strong>Full Name:</strong> ${escapeHtml(name)}</p>
      <p><strong>Email:</strong> ${escapeHtml(email)}</p>
      <p><strong>Message:</strong><br/>${escapeHtml(message, 8000).replace(/\r?\n/g, "<br/>")}</p>
    `;

	return sendMailWithRetry({
		from: mailbox(name || "Website Contact", smtpFrom()),
		replyTo: mailbox(name, address(email)),
		to: contactInbox(),
		subject: header(subject) || "New message from the website",
		html: emailTemplate(bodyContent),
	});
}

export type RegisterCoursePayload = {
	fullName: string;
	email: string;
	phone: string;
	courseId: string;
	experience: string;
	laptop: string;
	about: string;
	hearAbout: string[];
	paymentOption: string;
	agreeToTerms: boolean;
};

// Register Course Mail
export async function registerCourseMail(data: RegisterCoursePayload) {
	const courseName = formatCourseName(data.courseId);
	const hearAbout = Array.isArray(data.hearAbout) ? data.hearAbout.map((item) => text(item, 120)) : [];

	const bodyContent = `
      <h3>New Course Registration</h3>
      <p><strong>Full Name:</strong> ${escapeHtml(data.fullName, 160)}</p>
      <p><strong>Email:</strong> ${escapeHtml(data.email, 320)}</p>
      <p><strong>Phone:</strong> ${escapeHtml(data.phone, 40)}</p>
      <p><strong>Course:</strong> ${escapeHtml(courseName)}</p>
      <p><strong>Experience Level:</strong> ${escapeHtml(data.experience, 200)}</p>
      <p><strong>Laptop Available:</strong> ${escapeHtml(data.laptop, 200)}</p>
      <p><strong>About:</strong> ${escapeHtml(data.about, 4000)}</p>
      <p><strong>Heard About Us Via:</strong> ${escapeHtml(hearAbout.join(", "), 500)}</p>
      <p><strong>Payment Option:</strong> ${escapeHtml(data.paymentOption, 200)}</p>
      <p><strong>Agreed to Terms:</strong> ${data.agreeToTerms ? "Yes" : "No"}</p>
    `;

	return sendMailWithRetry({
		from: mailbox(data.fullName || "Course Registration", smtpFrom()),
		replyTo: mailbox(data.fullName, address(data.email)),
		to: emailPreference(data.courseId),
		subject: `New Course Registration - ${courseName}`,
		html: emailTemplate(bodyContent),
	});
}

// Newsletter Subscription Mail
export async function newsletterMail(email: string) {
	const bodyContent = `
      <p>New Newsletter Subscriber:</p>
      <p><strong>Email:</strong> ${escapeHtml(email, 320)}</p>
    `;

	return sendMailWithRetry({
		from: mailbox("Pearlcity Hub Newsletter", smtpFrom()),
		replyTo: address(email),
		to: contactInbox(),
		subject: "New Newsletter Subscription",
		html: emailTemplate(bodyContent),
	});
}

// User Feedback Mail after Registration
export async function registerCourseFeedbackMail(fullName: string, email: string, courseId: string) {
	const courseName = formatCourseName(courseId);
	const firstName = text(fullName, 160).split(/\s+/)[0] || "there";
	const courseEmail = emailPreference(courseId);

	const bodyContent = `
      <p>Dear ${escapeHtml(firstName)},</p>

      <p>Thank you for registering for our <strong>${escapeHtml(courseName)}</strong> Training Program! We're thrilled to have you on board and can't wait to help you build and enhance your ${escapeHtml(courseName)} skills.</p>

      <p>Our team is currently processing your registration, and we'll be in touch shortly with all the necessary details, including the program schedule, access instructions, and resources.</p>

      <p>In the meantime, if you have any questions or need assistance, feel free to reach out to us at <a href="mailto:${escapeHtml(courseEmail)}">${escapeHtml(courseEmail)}</a> or +234 906 561 6298.</p>

      <p>We're excited to support your journey into the world of ${escapeHtml(courseName)}!</p>

      <p>Warm regards,</p>
      <p><strong>${escapeHtml(courseName)} Team</strong><br/>Pearlcity Hub</p>
    `;

	return sendMailWithRetry({
		from: mailbox("Pearlcity Hub", smtpFrom()),
		to: address(email),
		subject: `Welcome to our ${courseName} Training Program!`,
		html: emailTemplate(bodyContent),
	});
}
