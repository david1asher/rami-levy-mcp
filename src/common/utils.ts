import { z } from "zod";

export class RamiLevyError extends Error {
  constructor(
    message: string,
    public status?: number,
    public response?: unknown,
  ) {
    super(message);
    this.name = "RamiLevyError";
  }
}

export function formatError(error: unknown): string {
  if (error instanceof RamiLevyError) {
    let message = `Rami Levy API Error: ${error.message}`;
    if (error.response) {
      message += `\nDetails: ${JSON.stringify(error.response)}`;
    }
    return message;
  }

  if (error instanceof z.ZodError) {
    return `Validation Error: ${JSON.stringify(error.errors)}`;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}
