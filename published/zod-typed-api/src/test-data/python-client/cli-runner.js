import { CLIRunner } from "{{TYPED_API_PATH}}";
import { z } from "zod";

const schemas = {
  add: {
    input: z.object({ a: z.number(), b: z.number() }),
    output: z.object({ result: z.number() }),
  },
  hello: {
    input: z.object({ name: z.string() }),
    output: z.object({ msg: z.string() }),
  },
};

const handlers = {
  add: async ({ a, b }) => ({ result: a + b }),
  hello: async ({ name }) => ({ msg: `hello ${name}` }),
};

const runner = new CLIRunner(schemas, handlers);
runner.run();
