import { ApiKeys } from "../../src/client/index.js";

import { components } from "./_generated/api.js";

/** The main client: keys look like `myapp_secret_live_…`. */
export const apiKeys = new ApiKeys(components.apiKeys, {
  prefix: "myapp",
});

/** A client with no options: prefix `vk`, type `secret`. */
export const defaultKeys = new ApiKeys(components.apiKeys);

/** A client that creates publishable keys unless told otherwise. */
export const pubKeys = new ApiKeys(components.apiKeys, {
  defaultType: "publishable",
  prefix: "myapp",
});
