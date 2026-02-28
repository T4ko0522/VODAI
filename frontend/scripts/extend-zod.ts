/**
 * Zod v4 に OpenAPI 拡張を適用する副作用モジュール。
 *
 * ESM では import 文はソースコード順に評価されるため、
 * このモジュールを generate-openapi.ts の最初に import することで
 * 他のスキーマファイルが評価される前に .openapi() メソッドが利用可能になる。
 */
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import z from "zod";

extendZodWithOpenApi(z);
