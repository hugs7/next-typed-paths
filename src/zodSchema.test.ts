import { API } from "@typescript/native/sync";
import { join } from "path";

import { virtualFileSystem } from "./utils";
import { createZodSchemaConverter, type ZodSchemaConverterOptions } from "./zodSchema";

/** Converts the `Wire` type alias declared in a virtual module. */
const wireToZodSchema = (source: string, options?: ZodSchemaConverterOptions): string => {
  const directory = join(import.meta.dirname, "..", "test");
  const filePath = join(directory, "wire.virtual.ts");
  const configPath = join(directory, "tsconfig.wire.virtual.json");
  const config = JSON.stringify({ compilerOptions: { strict: true }, files: [filePath] });
  const api = new API({
    cwd: directory,
    fs: virtualFileSystem({ [filePath]: source, [configPath]: config }),
  });
  try {
    const { checker } = api.createSnapshot({ openProjects: [configPath] }).getConfiguredProject(configPath)!;
    const type = checker.getTypeAtPosition(filePath, source.indexOf("Wire"))!;
    return createZodSchemaConverter(checker, options)(type);
  } finally {
    api.close();
  }
};

describe("createZodSchemaConverter", () => {
  it("preserves nested wire types, dates, records, tuples, nulls, and optional fields", () => {
    const schema = wireToZodSchema(
      `type Wire = {
        createdAt: Date;
        label?: string | null;
        values: [number, boolean];
        metadata: Record<string, never>;
      };`,
    );

    expect(schema).toBe(
      "z.strictObject({ createdAt: z.date(), label: z.string().nullable().optional(), values: z.tuple([z.number(), z.boolean()]), metadata: z.record(z.string(), z.never()) })",
    );
  });

  it("represents MongoDB ObjectIds as JSON strings", () => {
    const schema = wireToZodSchema("type Wire = { id: ObjectId }; declare class ObjectId {}");

    expect(schema).toBe("z.strictObject({ id: z.string() })");
  });

  it("throws when a schema type cannot be converted", () => {
    expect(() => wireToZodSchema("type Wire = { unresolved: any }")).toThrow(/Cannot generate a Zod schema/);
  });

  it("emits z.unknown() and warns instead of throwing when onUnresolved is 'warn'", () => {
    const warnings: string[] = [];
    const schema = wireToZodSchema("type Wire = { known: string; unresolved: any }", {
      onUnresolved: "warn",
      onWarning: (message) => warnings.push(message),
    });

    expect(schema).toBe("z.strictObject({ known: z.string(), unresolved: z.unknown() })");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("Cannot generate a Zod schema for any");
  });
});
