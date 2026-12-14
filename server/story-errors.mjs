export class StoryGenerationError extends Error {
  constructor(code, message, statusCode = 400, details = undefined) {
    super(message);
    this.name = "StoryGenerationError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}
