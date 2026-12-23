// Files in and out of this device.

const touch = matchMedia("(hover: none)").matches;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** `files` are { name, blob }. Phones get their share sheet, which can save to Photos. */
export async function saveFiles(files) {
  if (touch && files[0].blob.type.startsWith("image/")) {
    const shared = files.map(({ name, blob }) => new File([blob], name, { type: blob.type }));
    if (navigator.canShare?.({ files: shared })) {
      try {
        await navigator.share({ files: shared });
        return "shared";
      } catch (error) {
        if (error.name === "AbortError") return "cancelled";
      }
    }
  }
  for (const { name, blob } of files) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    await wait(250); // browsers drop downloads that start together
  }
  return "saved";
}

export const textFile = (name, text, type = "text/markdown") =>
  ({ name, blob: new Blob([text], { type: `${type};charset=utf-8` }) });

/** Ask for a file. Resolves to null if the reader closes the window. */
export function chooseFile(input) {
  return new Promise((resolve) => {
    input.value = "";
    input.onchange = () => resolve(input.files[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}
