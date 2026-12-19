import type { MediaKind } from "@/lib/media";

/** Delivery URL builders (pure). PRD FR-2: f_auto,q_auto, video keyframes, optional pixelation. */
export function cloudinaryUrls(cloudName: string) {
  const base = `https://res.cloudinary.com/${cloudName}`;
  const enc = (id: string) => id.split("/").map(encodeURIComponent).join("/");

  return {
    /** Optimised display URL. */
    display: (publicId: string, kind: MediaKind) =>
      kind === "image"
        ? `${base}/image/upload/f_auto,q_auto,c_limit,w_1600/${enc(publicId)}`
        : `${base}/video/upload/f_auto,q_auto,c_limit,w_1280/${enc(publicId)}`,

    /** Small square-ish thumbnail for lists and map popups. */
    thumb: (publicId: string, kind: MediaKind) =>
      kind === "image"
        ? `${base}/image/upload/c_fill,g_auto,w_480,h_360,f_auto,q_auto/${enc(publicId)}`
        : `${base}/video/upload/so_auto,c_fill,g_auto,w_480,h_360,f_jpg,q_auto/${enc(publicId)}.jpg`,

    /**
     * Clean JPEG still for Claude Vision. Images are capped at 1568 px (Claude's sweet spot);
     * videos use Cloudinary's automatic best-frame keyframe (so_auto).
     */
    vision: (publicId: string, kind: MediaKind) =>
      kind === "image"
        ? `${base}/image/upload/c_limit,w_1568,h_1568,f_jpg,q_auto:good/${enc(publicId)}`
        : `${base}/video/upload/so_auto,c_limit,w_1568,h_1568,f_jpg,q_auto:good/${enc(publicId)}.jpg`,

    /** Faces pixelated — used for public posts when Claude flags a privacy concern. */
    privacySafe: (publicId: string, kind: MediaKind) =>
      kind === "image"
        ? `${base}/image/upload/e_pixelate_faces:16/f_auto,q_auto,c_limit,w_1600/${enc(publicId)}`
        : `${base}/video/upload/so_auto,e_pixelate_faces:16,c_limit,w_1600,f_jpg,q_auto/${enc(publicId)}.jpg`,

    /** Original upload for X media upload (we transcode to X-friendly formats). */
    forX: (publicId: string, kind: MediaKind) =>
      kind === "image"
        ? `${base}/image/upload/c_limit,w_2048,h_2048,f_jpg,q_auto:good/${enc(publicId)}`
        : `${base}/video/upload/c_limit,w_1280,h_1280,vc_h264,ac_aac,f_mp4,q_auto/${enc(publicId)}.mp4`,
  };
}
