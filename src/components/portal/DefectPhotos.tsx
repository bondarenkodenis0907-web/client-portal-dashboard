"use client";
import Image from "next/image";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  type DefectPhoto,
  type PhotoPhase,
  photoPath,
  photoPhases,
  photoMaxSide,
  photoInputLimit,
} from "@/lib/defect-photo";
import { formatRequestDate, type StaffMember } from "@/lib/requests";

async function preparePhoto(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 20 * 1024 * 1024
  )
    throw new Error("Choose a JPEG, PNG or WebP up to 20 MB.");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(
      1,
      photoMaxSide / Math.max(bitmap.width, bitmap.height),
    );
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw Error("Image processing unavailable.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob || blob.size > photoInputLimit)
      throw new Error("Could not compress photo.");
    return blob;
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

function PhotoUpload({
  requestId,
  phase,
  slot,
}: {
  requestId: string;
  phase: PhotoPhase;
  slot: number;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const [file, setFile] = useState<File | null>(null);
  const [prepared, setPrepared] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const name = `${phase === "before" ? "Before" : "After"} photo ${slot}`;
  async function upload() {
    if (!file || busyRef.current || saved) return;
    busyRef.current = true;
    setBusy(true);
    setMessage("");
    try {
      const bytes = prepared ?? (await preparePhoto(file));
      setPrepared(bytes);
      const response = await fetch(photoPath(requestId, phase, slot), {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: bytes,
        cache: "no-store",
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw Error(
          result?.message ?? "Save not confirmed. Retry the same photo.",
        );
      }
      const result = await response.json();
      if (result.saved !== true)
        throw Error("Save not confirmed. Retry the same photo.");
      setSaved(true);
      setFile(null);
      setPrepared(null);
      if (inputRef.current) inputRef.current.value = "";
      if (cameraRef.current) cameraRef.current.value = "";
      setMessage("Saved. Refreshing evidence.");
      router.refresh();
    } catch (error) {
      setMessage(
        error instanceof TypeError
          ? "Save not confirmed. Retry the same photo."
          : error instanceof Error
            ? error.message
            : "Save not confirmed. Retry the same photo.",
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="min-w-0 space-y-2 rounded-lg border border-slate-200 p-3">
      <label
        className="block text-sm font-medium"
        htmlFor={`photo-${phase}-${slot}`}
      >
        {name}
      </label>
      <input
        ref={inputRef}
        id={`photo-${phase}-${slot}`}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={busy || saved}
        className="block w-full max-w-full text-xs file:mr-2 file:min-h-11 file:max-w-full file:rounded-md file:border-0 file:bg-blue-50 file:px-2 file:font-semibold file:text-blue-800"
        onChange={(e) => {
          if (cameraRef.current) cameraRef.current.value = "";
          setFile(e.target.files?.[0] ?? null);
          setPrepared(null);
          setMessage("");
        }}
      />
      <label
        className="block text-xs font-medium"
        htmlFor={`camera-${phase}-${slot}`}
      >
        Take {name.toLowerCase()}
      </label>
      <input
        ref={cameraRef}
        id={`camera-${phase}-${slot}`}
        type="file"
        accept="image/*"
        capture="environment"
        disabled={busy || saved}
        className="block w-full max-w-full text-xs file:mr-2 file:min-h-11 file:max-w-full file:rounded-md file:border-0 file:bg-blue-50 file:px-2 file:font-semibold file:text-blue-800"
        onChange={(e) => {
          if (inputRef.current) inputRef.current.value = "";
          setFile(e.target.files?.[0] ?? null);
          setPrepared(null);
          setMessage("");
        }}
      />
      <button
        type="button"
        disabled={!file || busy || saved}
        onClick={upload}
        className="min-h-11 w-full rounded-md bg-blue-700 px-3 text-sm font-semibold text-white disabled:bg-slate-300 disabled:text-slate-700"
      >
        {busy ? "Saving…" : saved ? "Saved" : `Upload ${name.toLowerCase()}`}
      </button>
      {message && (
        <p role={saved ? "status" : "alert"} className="text-sm break-words">
          {message}
        </p>
      )}
    </div>
  );
}

export function DefectPhotos({
  requestId,
  photos,
  staff,
}: {
  requestId: string;
  photos: DefectPhoto[];
  staff: StaffMember[];
}) {
  return (
    <section
      aria-labelledby="defect-photos-title"
      className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-6"
    >
      <h2 id="defect-photos-title" className="font-semibold">
        Defect photos
      </h2>
      <p className="text-sm text-slate-600">
        Internal evidence. Take a photo or choose one from your phone. Up to two
        photos per stage. Saved photos cannot be replaced. The date shown is the
        upload time.
      </p>
      {photoPhases.map((phase) => (
        <div key={phase} className="space-y-2">
          <h3 className="font-semibold text-sm">
            {phase === "before" ? "Before repair" : "After repair"}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {[1, 2].map((slot) => {
              const photo = photos.find(
                (p) => p.phase === phase && p.slot === slot,
              );
              if (!photo)
                return (
                  <PhotoUpload
                    key={slot}
                    requestId={requestId}
                    phase={phase}
                    slot={slot}
                  />
                );
              const url = photoPath(requestId, phase, slot);
              const title = `${phase === "before" ? "Before" : "After"} photo ${slot}`;
              return (
                <figure
                  key={slot}
                  className="min-w-0 space-y-2 rounded-lg border border-slate-200 p-2"
                >
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open ${title.toLowerCase()}`}
                  >
                    <Image
                      unoptimized
                      src={url}
                      alt={title}
                      width={1600}
                      height={1200}
                      className="h-48 w-full rounded-md bg-slate-100 object-contain"
                    />
                  </a>
                  <figcaption className="text-xs text-slate-600">
                    {title} · {formatRequestDate(photo.uploaded_at)} ·{" "}
                    {staff.find((s) => s.user_id === photo.uploader_id)
                      ?.display_name ?? "Staff member"}
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
