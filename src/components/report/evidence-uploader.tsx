"use client";

import { CameraIcon, ImagePlusIcon, Loader2Icon, PlayIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { MEDIA_RULES } from "@/lib/media";
import { uploadMedia, type UploadedMedia } from "@/lib/upload/cloudinary-upload";

const ACCEPT = [...MEDIA_RULES.image.mimes, ...MEDIA_RULES.video.mimes].join(",");

interface Item {
  id: string;
  file: File;
  preview: string;
  status: "uploading" | "done" | "error";
  progress: number;
  error?: string;
  media?: UploadedMedia;
}

export interface EvidenceUploaderProps {
  onChange: (media: UploadedMedia[], busy: boolean) => void;
}

export function EvidenceUploader({ onChange }: EvidenceUploaderProps) {
  const [items, setItems] = useState<Item[]>([]);
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onChange);
  const seq = useRef(0);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onChangeRef.current(
      items.filter((i) => i.status === "done" && i.media).map((i) => i.media!),
      items.some((i) => i.status === "uploading"),
    );
  }, [items]);

  // release object URLs on unmount
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => () => itemsRef.current.forEach((i) => URL.revokeObjectURL(i.preview)), []);

  const patch = (id: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const start = async (item: Item) => {
    patch(item.id, { status: "uploading", progress: 0, error: undefined });
    try {
      const media = await uploadMedia(item.file, (progress) => patch(item.id, { progress }));
      patch(item.id, { status: "done", progress: 100, media });
    } catch (e) {
      patch(item.id, { status: "error", error: e instanceof Error ? e.message : "Upload failed" });
    }
  };

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const room = MEDIA_RULES.maxFiles - items.length;
    const fresh = Array.from(files)
      .slice(0, Math.max(0, room))
      .map<Item>((file) => ({
        id: `m${++seq.current}`,
        file,
        preview: URL.createObjectURL(file),
        status: "uploading",
        progress: 0,
      }));
    setItems((xs) => [...xs, ...fresh]);
    fresh.forEach((i) => void start(i));
  };

  const remove = (id: string) =>
    setItems((xs) => {
      const gone = xs.find((x) => x.id === id);
      if (gone) URL.revokeObjectURL(gone.preview);
      return xs.filter((x) => x.id !== id);
    });

  const full = items.length >= MEDIA_RULES.maxFiles;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="default" size="lg" disabled={full} onClick={() => cameraInput.current?.click()}>
          <CameraIcon /> Take photo
        </Button>
        <Button type="button" variant="outline" size="lg" disabled={full} onClick={() => galleryInput.current?.click()}>
          <ImagePlusIcon /> Gallery
        </Button>
      </div>
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        aria-label="Take a photo"
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={galleryInput}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        aria-label="Choose photos or videos"
        data-testid="gallery-input"
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <p className="text-muted-foreground text-xs">
        Up to {MEDIA_RULES.maxFiles} files · photos (JPEG/PNG/WebP, max 10 MB) · videos (MP4/MOV, max 30 s / 50 MB)
      </p>

      {items.length > 0 && (
        <ul className="grid grid-cols-3 gap-2" aria-label="Selected evidence">
          {items.map((i) => (
            <li key={i.id} className="bg-muted relative aspect-square overflow-hidden rounded-2xl border">
              {i.file.type.startsWith("video/") ? (
                <div className="flex size-full items-center justify-center">
                  <video src={i.preview} className="absolute inset-0 size-full object-cover" muted playsInline />
                  <PlayIcon className="relative size-8 text-white drop-shadow" />
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                <img src={i.preview} alt={`Evidence ${i.file.name}`} className="size-full object-cover" />
              )}

              {i.status === "uploading" && (
                <div className="bg-background/80 absolute inset-x-0 bottom-0 space-y-1 p-1.5" role="status">
                  <span className="flex items-center gap-1 text-[11px] font-semibold">
                    <Loader2Icon className="size-3 animate-spin" /> Uploading {i.progress}%
                  </span>
                  <Progress value={i.progress} className="h-1" />
                </div>
              )}
              {i.status === "error" && (
                <div className="bg-background/90 absolute inset-0 flex flex-col items-center justify-center gap-1 p-2 text-center">
                  <p className="text-destructive text-[11px] font-semibold" role="alert">
                    {i.error}
                  </p>
                  <Button type="button" size="xs" variant="outline" onClick={() => void start(i)}>
                    <RotateCcwIcon /> Retry
                  </Button>
                </div>
              )}
              <button
                type="button"
                onClick={() => remove(i.id)}
                aria-label={`Remove ${i.file.name}`}
                className="bg-background/90 absolute top-1 right-1 rounded-full p-1 shadow"
              >
                <XIcon className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
