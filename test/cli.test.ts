import { describe, expect, it } from "vitest";

import { createProgram } from "../src/cli.js";
import { cliMetadata } from "../src/index.js";

describe("notion-cli bootstrap", () => {
  it("exposes CLI metadata", () => {
    expect(cliMetadata).toEqual({
      description: "A small, reliable Notion CLI for agents and humans.",
      name: "notion-cli",
      version: "0.1.0"
    });
  });

  it("prints help without throwing", () => {
    const program = createProgram();
    const help = program.helpInformation();

    expect(help).toContain("Usage: notion-cli [options]");
    expect(help).toContain("A small, reliable Notion CLI for agents and humans.");
    expect(help).toContain("--version");
  });
});
