// Entry point for `npm test`. Add each new test file here.
import { args, exit } from "andromeda:process";
import { runAll } from "./harness.ts";

import "./config.test.ts";
import "./visible.test.ts";
import "./accounts.test.ts";
import "./web-people.test.ts";
import "./web-thoughts.test.ts";
import "./mcp.test.ts";
import "./model.test.ts";
import "./linkify.test.ts";
import "./account.test.ts";
import "./docs.test.ts";

const failed = await runAll(args[0] ?? "");
exit(failed === 0 ? 0 : 1);
