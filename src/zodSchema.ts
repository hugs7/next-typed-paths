import {
  type Checker,
  ObjectFlags,
  SymbolFlags,
  type Type,
  TypeFlags,
  type TypeReference,
} from "@typescript/native/unstable/sync";

import type { UnresolvedSchemaMode } from "@/types";

const propertyKey = (name: string): string => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));

const literalSchema = (value: string | number | boolean): string => `z.literal(${JSON.stringify(value)})`;

export type ZodSchemaConverter = (type: Type) => string;

export type ZodSchemaConverterOptions = {
  /** How to handle a type that can't be converted. `warn` emits `z.unknown()` instead of throwing. Defaults to `error`. */
  onUnresolved?: UnresolvedSchemaMode;
  /** Called when a type is replaced with `z.unknown()`. Defaults to `console.warn`. */
  onWarning?: (message: string) => void;
};

/**
 * Creates a converter from resolved TypeScript wire types to equivalent generated Zod schemas.
 * Conversions are memoized by type id, so types shared between contracts are converted once.
 *
 * @param checker - Checker of the program the types belong to
 * @param options - How to handle types that can't be converted
 * @returns A function converting a type to Zod schema source
 */
export const createZodSchemaConverter = (
  checker: Checker,
  { onUnresolved = "error", onWarning = console.warn }: ZodSchemaConverterOptions = {},
): ZodSchemaConverter => {
  const memo = new Map<number, string>();
  const inProgress = new Set<number>();

  const warn = (error: unknown): void => {
    const message = error instanceof Error ? error.message : String(error);
    onWarning(`⚠️  ${message} — emitting z.unknown()`);
  };

  const objectSchema = (type: Type): string => {
    const properties = checker.getPropertiesOfType(type);
    if (properties.length === 0) {
      const stringIndex = checker
        .getIndexInfosOfType(type)
        .find(({ keyType }) => (keyType.flags & TypeFlags.String) !== 0);
      if (stringIndex) return `z.record(z.string(), ${convert(stringIndex.valueType)})`;
    }

    const propertyTypes = properties.length > 0 ? checker.getTypeOfSymbol(properties) : [];
    const fields = properties.map((property, index) => {
      const propertyType = propertyTypes[index];
      if (!propertyType) {
        if (onUnresolved === "error") throw new Error(`Cannot resolve the type of property ${property.name}`);
        warn(`Cannot resolve the type of property ${property.name}`);
        return `${propertyKey(property.name)}: z.unknown()`;
      }
      try {
        const schema =
          property.flags & SymbolFlags.Optional ? `${definedSchema(propertyType)}.optional()` : convert(propertyType);
        return `${propertyKey(property.name)}: ${schema}`;
      } catch (error) {
        if (onUnresolved === "error") {
          throw new Error(`Cannot generate a Zod schema for property ${property.name}`, { cause: error });
        }
        warn(error);
        return `${propertyKey(property.name)}: z.unknown()`;
      }
    });
    return `z.strictObject({ ${fields.join(", ")} })`;
  };

  /** Schema for an optional property's type, without the `undefined` its optionality adds. */
  const definedSchema = (type: Type): string => {
    const definedTypes = type.isUnionType()
      ? type.getTypes().filter((member) => !(member.flags & TypeFlags.Undefined))
      : [type];
    const nonNullType =
      definedTypes.length === 2 && definedTypes.some((member) => member.flags & TypeFlags.Null)
        ? definedTypes.find((member) => !(member.flags & TypeFlags.Null))
        : undefined;
    if (nonNullType) return `${convert(nonNullType)}.nullable()`;
    if (definedTypes.length === 1 && definedTypes[0]) return convert(definedTypes[0]);
    return `z.union([${definedTypes.map(convert).join(", ")}])`;
  };

  const convertUncached = (type: Type): string => {
    const { flags } = type;
    if (flags & TypeFlags.String) return "z.string()";
    if (flags & TypeFlags.Number) return "z.number()";
    if (flags & TypeFlags.Boolean) return "z.boolean()";
    if (type.isStringLiteralType() || type.isNumberLiteralType()) return literalSchema(type.value);
    if (type.isBooleanLiteralType()) return literalSchema(type.value);
    if (flags & TypeFlags.Null) return "z.null()";
    if (flags & TypeFlags.Undefined) return "z.undefined()";
    if (flags & TypeFlags.Never) return "z.never()";
    if (flags & TypeFlags.Unknown) return "z.unknown()";
    if (flags & TypeFlags.Any) throw new Error(`Cannot generate a Zod schema for any: ${checker.typeToString(type)}`);

    if (type.isUnionType()) {
      const members = type.getTypes();
      if (members.length === 2) {
        const defined = members.find((member) => !(member.flags & TypeFlags.Undefined));
        if (defined && members.some((member) => member.flags & TypeFlags.Undefined)) {
          return `${convert(defined)}.optional()`;
        }
        const nonNull = members.find((member) => !(member.flags & TypeFlags.Null));
        if (nonNull && members.some((member) => member.flags & TypeFlags.Null)) return `${convert(nonNull)}.nullable()`;
      }
      return `z.union([${members.map(convert).join(", ")}])`;
    }

    if (type.isIntersectionType()) {
      return type
        .getTypes()
        .map(convert)
        .reduce((left, right) => `z.intersection(${left}, ${right})`);
    }

    if (type.isObjectType()) {
      // Each checker call is a round trip, so only named and generic types are inspected further.
      const { objectFlags } = type;
      if (objectFlags & (ObjectFlags.ClassOrInterface | ObjectFlags.Reference)) {
        const name = type.getSymbol()?.name;
        if (name === "Date" || name === "NativeDate") return "z.date()";
        if (name === "ObjectId") return "z.string()";
      }
      if (objectFlags & ObjectFlags.Reference) {
        if (checker.isTupleType(type)) {
          return `z.tuple([${checker
            .getTypeArguments(type as TypeReference)
            .map(convert)
            .join(", ")}])`;
        }
        if (checker.isArrayType(type)) {
          const [element] = checker.getTypeArguments(type as TypeReference);
          if (element) return `z.array(${convert(element)})`;
        }
      }
      return objectSchema(type);
    }

    throw new Error(`Cannot generate a Zod schema for type: ${checker.typeToString(type)}`);
  };

  const convert = (type: Type): string => {
    const cached = memo.get(type.id);
    if (cached !== undefined) return cached;
    if (inProgress.has(type.id)) {
      const error = new Error(`Cannot generate a Zod schema for recursive type: ${checker.typeToString(type)}`);
      if (onUnresolved === "error") throw error;
      warn(error);
      return "z.unknown()";
    }
    inProgress.add(type.id);
    try {
      const schema = convertUncached(type);
      memo.set(type.id, schema);
      return schema;
    } catch (error) {
      if (onUnresolved === "error") throw error;
      warn(error);
      memo.set(type.id, "z.unknown()");
      return "z.unknown()";
    } finally {
      inProgress.delete(type.id);
    }
  };

  return convert;
};
