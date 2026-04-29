import { z } from "zod";

export const cliMetadataSchema = z.object({
  description: z.string(),
  name: z.string(),
  version: z.string()
});

export type CliMetadata = z.infer<typeof cliMetadataSchema>;

export const cliMetadata: CliMetadata = cliMetadataSchema.parse({
  description: "A small, reliable Notion CLI for agents and humans.",
  name: "notion-cli",
  version: "0.1.0"
});
