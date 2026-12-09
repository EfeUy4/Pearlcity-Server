export type ErrorInfo = {
	code?: string;
	message: string;
};

/**
 * Normalises unknown errors (SMTP errors, Node socket errors, plain strings)
 * into something safe to log and return to the client.
 */
export function describeError(error: unknown): ErrorInfo {
	if (error instanceof Error) {
		const code = (error as NodeJS.ErrnoException).code;
		return { code, message: error.message };
	}

	return { message: String(error) };
}
