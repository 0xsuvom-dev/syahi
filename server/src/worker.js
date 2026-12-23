// Cloudflare entry point. The real work is in api.js and usage.js, which run in plain Node too.

import { DurableObject } from "cloudflare:workers";
import { handleApi } from "./api.js";
import { handleFront, toHttps } from "./front.js";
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
    const secure = toHttps(request);
    if (secure) return secure;
    const { pathname } = new URL(request.url);
    if (pathname === "/") return handleFront(request, env);
    if (!/^\/(api|auth)\//.test(pathname)) return env.ASSETS.fetch(request);
    const usage = env.USAGE.get(env.USAGE.idFromName("everyone"));
    return handleApi(request, env, usage);
  },
};
