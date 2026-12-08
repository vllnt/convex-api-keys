import { v } from "convex/values";

/** Arbitrary JSON metadata stored on a key. */
export const jsonValue = v.any();

/** A client result passed through to the caller unchanged. */
export const passThrough = v.any();
