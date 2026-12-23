// Cloudflare entry point. The real work is in api.js and usage.js, which run in plain Node too.

import { DurableObject } from "cloudflare:workers";
import { handleApi } from "./api.js";
import { handleFront } from "./front.js";
import { forget, take, used } from "./usage.js";

// One shared instance keeps today's counts.
export class Usage extends DurableObject {
  take(job, user, limit) {
    return take(this.ctx.storage.sql, job, user, limit);
  }
  used(job, user) {
    return used(this.ctx.storage.sql, job, user);
  }
  forget(user) {
    forget(this.ctx.storage.sql, user);
  }
}

export default {
  fetch(request, env) {
    if (new URL(request.url).pathname === "/") return handleFront(request, env);
    const usage = env.USAGE.get(env.USAGE.idFromName("everyone"));
    return handleApi(request, env, usage);
  },
};
