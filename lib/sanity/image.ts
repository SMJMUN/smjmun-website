import { createImageUrlBuilder } from "@sanity/image-url";
import type { SanityImageSource } from "@sanity/image-url";
import { client } from "./client";

const builder = createImageUrlBuilder(client);

/**
 * Generate an optimized image URL from a Sanity image asset.
 *
 * Usage:
 *   urlFor(post.coverImage).width(800).url()
 */
export function urlFor(source: SanityImageSource) {
  // auto=format: the Sanity CDN serves AVIF/WebP to browsers that accept them
  // (most images here are rendered `unoptimized`, so this is their only
  // format negotiation). fit=max never upscales past the original.
  return builder.image(source).auto("format").fit("max");
}
