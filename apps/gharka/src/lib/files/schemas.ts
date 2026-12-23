import { z } from "zod";
import { PUBLIC_IMAGE_PATH } from "./store";

/** A picture is either one staff uploaded (our own public path) or an https link already on file. */
export const imageRef = z.union([z.url({ protocol: /^https$/ }).max(2000), z.string().regex(PUBLIC_IMAGE_PATH, "Not an uploaded image")]);
