export type ParamTypeMap = {
  /** The name of the type to import */
  type: string;
  /** The module path to import from */
  from: string;
};

export type ContractMode = "auto" | "external" | "internal";

/**
 * How the generator handles a schema type it cannot resolve.
 * `warn` emits `z.unknown()` for that schema and logs a warning instead of aborting generation,
 * which keeps `generate` working when a workspace dependency is stale or not built yet.
 */
export type UnresolvedSchemaMode = "error" | "warn";

/**
 * Configuration options for route generation
 */
export interface RouteConfig {
  /** Input directory to scan (e.g., "./app/api") */
  input: string;
  /** Output file path for generated routes */
  output: string;
  /** Watch for changes and regenerate */
  watch?: boolean;
  /**
   * Base prefix for all routes
   * Defaults to the input path relative to ./app.
   * For example, if input is "./app/api", the default basePrefix will be "/api".
   *
   * As a fallback, "/" is used if the input path cannot be parsed.
   */
  basePrefix?: string;
  /**
   * Parameter type map configuration
   * Allows importing a type that defines parameter types
   * @example
   * { type: "MyParamTypes", from: "./types" }
   */
  paramTypeMap?: ParamTypeMap;
  /** Name for the generated routes constant (defaults to "routes") */
  routesName?: string;
  /** Discover route contracts and include them in generated output (defaults to true) */
  contracts?: boolean;
  /**
   * How generated contracts reference route schemas.
   * Internal output imports route contracts; external output emits standalone Zod schemas.
   * Auto detects whether output is inside the Next.js project (defaults to "auto").
   */
  contractMode?: ContractMode;
  /** Additional imports to include in generated file */
  imports?: string[];
  /**
   * What to do when a schema type can't be resolved, for example when a workspace package's types
   * aren't built yet. `warn` emits `z.unknown()` for the offending schema and continues; `error`
   * aborts generation. Defaults to `error`.
   */
  onUnresolvedSchema?: UnresolvedSchemaMode;
}
