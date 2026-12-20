import { readdirSync, readFileSync } from 'node:fs';
import { Schema } from 'effect';
import { Exchange } from './exchange';

const fixtures = new URL('./fixtures/', import.meta.url);
const decode = Schema.decodeUnknownSync(Exchange);

/** The stored exchanges under fixtures/, by bound tag, then by outcome ID. */
export const load = (): Map<string, Map<string, Exchange>> =>
  new Map(
    readdirSync(fixtures).map((tag) => [
      tag,
      new Map(
        readdirSync(new URL(`${tag}/`, fixtures)).map((file) => {
          const exchange = decode(
            JSON.parse(readFileSync(new URL(`${tag}/${file}`, fixtures), 'utf8')),
          );
          return [exchange.outcome, exchange];
        }),
      ),
    ]),
  );
