declare module "csv-parser" {
  import { Transform } from "stream";

  interface CsvParserOptions {
    separator?: string;
    headers?: string[] | boolean;
    skipLines?: number;
    strict?: boolean;
  }

  function csvParser(options?: CsvParserOptions): Transform;

  export = csvParser;
}