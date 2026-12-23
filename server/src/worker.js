// Cloudflare entry point. The real work is in api.js and usage.js, which run in plain Node too.

import { DurableObject } from "cloudflare:workers";
import { handleApi } from "./api.js";
import { take } from "./usage.js";

// One shared instance counts everyone's recordings, so the daily total is exact.
export class Usage extends DurableObject {
  take(job, device, limits) {
    return take(this.ctx.storage.sql, job, device, limits);
  }
}

export default {
  fetch(request, env) {
    const usage = env.USAGE.get(env.USAGE.idFromName("everyone"));
    return handleApi(request, env, usage);
  },
};
