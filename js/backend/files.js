/** Photo uploads (Supabase Storage bucket "photos") and browser downloads. */

/** Re-encodes large photos to at most 1600px JPEG so uploads stay small. */
function shrinkImage(file) {
  return new Promise((resolve) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400 * 1024) return resolve(file);
    const img = new Image(),
      url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, 1600 / Math.max(img.width, img.height)),
        c = document.createElement("canvas");
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => resolve(b && b.size < file.size ? b : file), "image/jpeg", 0.85);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

const EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
};
const DOC_TYPES = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const randomId = () =>
  crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);

/**
 * @param {() => object} getClient   returns the Supabase client
 * @param {() => object|null} getUser returns the signed-in user ({ id })
 * @param {(msg: string) => void} report
 */
export function createPhotoStore(getClient, getUser, report) {
  return {
    async upload(file) {
      try {
        const sb = getClient(),
          me = getUser();
        const blob = await shrinkImage(file);
        const type = blob.type || file.type || "image/jpeg";
        // <user id>/<random uuid>.<ext>: unguessable, and the storage policy
        // only lets people upload into their own folder.
        const path = (me ? me.id : "anon") + "/" + randomId() + "." + (EXTENSIONS[type] || "jpg");
        const r = await sb.storage.from("photos").upload(path, blob, { contentType: type, cacheControl: "31536000" });
        if (r.error) throw r.error;
        return { url: sb.storage.from("photos").getPublicUrl(path).data.publicUrl };
      } catch (e) {
        report("Photo upload failed: " + ((e && e.message) || e));
        throw e;
      }
    },
    /** Permit / contract document (PDF or image) into the "docs" bucket (round 3). */
    async uploadDoc(file) {
      try {
        const sb = getClient(),
          me = getUser();
        const type = file.type || "application/pdf";
        if (!DOC_TYPES[type]) throw new Error("only PDF, JPEG, PNG or WebP files can be attached");
        if (file.size > 10485760) throw new Error("the file is larger than 10 MB");
        const path = (me ? me.id : "anon") + "/" + randomId() + "." + DOC_TYPES[type];
        const r = await sb.storage.from("docs").upload(path, file, { contentType: type, cacheControl: "31536000" });
        if (r.error) throw r.error;
        return { url: sb.storage.from("docs").getPublicUrl(path).data.publicUrl };
      } catch (e) {
        report("Document upload failed: " + ((e && e.message) || e));
        throw e;
      }
    },
  };
}

/** Plain browser download; CSV gets a BOM so Excel reads UTF-8. */
export const downloads = {
  async save({ filename, data }) {
    const name = filename || "download.txt",
      body = data == null ? "" : data;
    const isCsv = /\.csv$/i.test(name);
    const type = isCsv
      ? "text/csv;charset=utf-8"
      : /\.json$/i.test(name)
        ? "application/json"
        : /\.pdf$/i.test(name)
          ? "application/pdf"
          : "application/octet-stream";
    const parts = isCsv && typeof body === "string" ? ["\ufeff", body] : [body];
    const url = URL.createObjectURL(new Blob(parts, { type })),
      a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  },
};
