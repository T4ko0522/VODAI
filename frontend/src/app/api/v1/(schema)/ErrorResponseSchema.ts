import type {
  KnownHttpStatusCodeType,
} from "@/types/ErrorResponse";

import type { OmitMultiple, ReplaceFirstArg } from "@/types/utils";
import z from "zod";
import {
  KnownHttpStatusMessages,
} from "@/types/ErrorResponse";

export const SrcErrorResponseSchema = z
  .custom<
    KnownHttpStatusCodeType | { code: KnownHttpStatusCodeType, message: string }
>()
  .transform((custom) => {
    if (typeof custom === "number") {
      return [
        {
          code: custom,
          status: KnownHttpStatusMessages[custom],
          message: KnownHttpStatusMessages[custom],
        },
        { status: custom },
      ] as const;
    }
    else {
      return [
        {
          code: custom.code,
          status: KnownHttpStatusMessages[custom.code],
          message: custom.message,
        },
        { status: custom.code },
      ] as const;
    }
  });

export const ErrorResponseSchema = SrcErrorResponseSchema as OmitMultiple<
  typeof SrcErrorResponseSchema,
  ["parse", "parseAsync", "safeParse", "safeParseAsync"]
> & {
  parse: ReplaceFirstArg<
    typeof SrcErrorResponseSchema.parse,
    KnownHttpStatusCodeType | { code: KnownHttpStatusCodeType, message: string }
  >
  parseAsync: ReplaceFirstArg<
    typeof SrcErrorResponseSchema.parseAsync,
    KnownHttpStatusCodeType | { code: KnownHttpStatusCodeType, message: string }
  >
  safeParse: ReplaceFirstArg<
    typeof SrcErrorResponseSchema.safeParse,
    KnownHttpStatusCodeType | { code: KnownHttpStatusCodeType, message: string }
  >
  safeParseAsync: ReplaceFirstArg<
    typeof SrcErrorResponseSchema.safeParseAsync,
    KnownHttpStatusCodeType | { code: KnownHttpStatusCodeType, message: string }
  >
};

export const ErrResp = ErrorResponseSchema;
export type ErrRespType = z.infer<typeof ErrResp>;
