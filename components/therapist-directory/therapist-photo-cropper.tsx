"use client";

import { Loader2, ScissorsSquare } from "lucide-react";
import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, PointerEvent } from "react";

import { Button } from "@/components/ui/button";

type CropState = {
  x: number;
  y: number;
  zoom: number;
};

function fitToSquare(dimensions: { width: number; height: number }) {
  const base = 520;
  return Math.max(base / dimensions.width, base / dimensions.height);
}

export function TherapistPhotoCropper({
  currentPhotoUrl,
  disabled,
  uploadPhotoAction,
  therapistId,
}: {
  currentPhotoUrl?: string | null;
  disabled?: boolean;
  therapistId: string;
  uploadPhotoAction: (formData: FormData) => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(
    currentPhotoUrl ?? null,
  );
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string>();
  const [imageDimensions, setImageDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [cropState, setCropState] = useState<CropState>({
    x: 0,
    y: 0,
    zoom: 1.2,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(
    null,
  );

  const containerSize = 360;
  const targetPx = 600;

  useEffect(() => {
    return () => {
      if (selectedFile) {
        URL.revokeObjectURL(sourceUrl ?? "");
      }
    };
  }, [selectedFile, sourceUrl]);

  useEffect(() => {
    setSourceUrl(currentPhotoUrl ?? null);
    setSelectedFile(null);
  }, [currentPhotoUrl]);

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    const imageUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setSourceUrl(imageUrl);
    setError(undefined);
    setImageDimensions(null);
    setCropState((state) => ({
      ...state,
      x: 0,
      y: 0,
      zoom: 1.2,
    }));
  }

  async function onImageLoad(image: HTMLImageElement) {
    const natural = {
      width: image.naturalWidth || image.width,
      height: image.naturalHeight || image.height,
    };

    const baseZoom = fitToSquare(natural);
    setImageDimensions(natural);
    setCropState((state) => ({
      ...state,
      zoom: Math.max(baseZoom, state.zoom),
      x: 0,
      y: 0,
    }));
  }

  function clampAxis(
    value: number,
    source: number,
    viewport: number,
    zoom: number,
  ) {
    const sourceSpan = viewport / zoom;
    if (source <= sourceSpan) {
      return 0;
    }
    return Math.min(Math.max(0, value), source - sourceSpan);
  }

  const maxZoom = useMemo(() => {
    if (!imageDimensions) {
      return 4;
    }
    return Math.max(fitToSquare(imageDimensions) * 3, 1);
  }, [imageDimensions]);

  useEffect(() => {
    if (!imageDimensions) {
      return;
    }
    const nextMinZoom = fitToSquare(imageDimensions);
    if (cropState.zoom < nextMinZoom) {
      setCropState((state) => ({
        ...state,
        zoom: nextMinZoom,
      }));
    }
  }, [imageDimensions, cropState.zoom]);

  const panStyle = useMemo(() => {
    if (!imageDimensions) {
      return {};
    }

    return {
      backgroundImage: sourceUrl ? `url("${sourceUrl}")` : "none",
      backgroundSize: `${Math.round(imageDimensions.width * cropState.zoom)}px ${Math.round(imageDimensions.height * cropState.zoom)}px`,
      backgroundPosition: `-${Math.round(cropState.x * cropState.zoom)}px -${Math.round(cropState.y * cropState.zoom)}px`,
    };
  }, [imageDimensions, sourceUrl, cropState]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!imageDimensions || disabled) {
      return;
    }
    event.preventDefault();
    setIsDragging(true);
    setDragStart({ x: event.clientX, y: event.clientY });
    (event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!isDragging || !imageDimensions || !dragStart) {
      return;
    }

    const deltaX = event.clientX - dragStart.x;
    const deltaY = event.clientY - dragStart.y;
    const factor = 1 / cropState.zoom;

    setCropState((state) => {
      const nextX = clampAxis(
        state.x - deltaX * factor,
        imageDimensions.width,
        containerSize,
        state.zoom,
      );
      const nextY = clampAxis(
        state.y - deltaY * factor,
        imageDimensions.height,
        containerSize,
        state.zoom,
      );
      return { ...state, x: nextX, y: nextY };
    });

    setDragStart({ x: event.clientX, y: event.clientY });
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!isDragging) {
      return;
    }
    setIsDragging(false);
    setDragStart(null);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  }

  function onZoomChange(value: string) {
    const nextZoom = Number(value);
    if (!imageDimensions) {
      setCropState((state) => ({ ...state, zoom: nextZoom }));
      return;
    }

    const currentCenter = {
      x: cropState.x + containerSize / cropState.zoom / 2,
      y: cropState.y + containerSize / cropState.zoom / 2,
    };
    const nextX = clampAxis(
      currentCenter.x - containerSize / nextZoom / 2,
      imageDimensions.width,
      containerSize,
      nextZoom,
    );
    const nextY = clampAxis(
      currentCenter.y - containerSize / nextZoom / 2,
      imageDimensions.height,
      containerSize,
      nextZoom,
    );

    setCropState({ ...cropState, zoom: nextZoom, x: nextX, y: nextY });
  }

  async function finalizeCrop() {
    if (!selectedFile || !sourceUrl || !imageDimensions) {
      return;
    }

    setUploading(true);
    setError(undefined);

    try {
      const image = document.createElement("img");
      image.src = sourceUrl;

      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("Could not read image."));
      });

      const sourceSize = containerSize / cropState.zoom;
      const canvas = document.createElement("canvas");
      canvas.width = targetPx;
      canvas.height = targetPx;

      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("Canvas is unavailable.");
      }

      context.drawImage(
        image,
        cropState.x,
        cropState.y,
        sourceSize,
        sourceSize,
        0,
        0,
        targetPx,
        targetPx,
      );

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((value) => resolve(value), "image/jpeg", 0.88),
      );

      if (!blob) {
        throw new Error("Could not build final image.");
      }

      const file = new File([blob], "therapist-profile-photo.jpg", {
        type: "image/jpeg",
        lastModified: Date.now(),
      });

      const formData = new FormData();
      formData.append("therapistId", therapistId);
      formData.append("photo", file);

      await uploadPhotoAction(formData);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not crop image.",
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-4 rounded-lg border border-border bg-card p-4">
      <p className="text-sm font-medium">Profile photo</p>
      <p className="text-xs text-muted-foreground">
        Drag inside the square to reposition and use zoom for a tighter crop.
        All photos are uploaded at a consistent card size.
      </p>

      <div className="grid gap-3">
        <label className="inline-flex cursor-pointer items-center justify-center rounded-md border border-dashed border-border bg-muted/40 p-3 text-xs text-muted-foreground">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={onPick}
            disabled={disabled}
          />
          <span>Choose therapist photo</span>
        </label>

        <div
          className="relative mx-auto h-[360px] w-[360px] overflow-hidden rounded-lg border border-border"
          role="presentation"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {sourceUrl ? (
            <div className="h-full w-full bg-center" style={panStyle} />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-muted/40 text-xs text-muted-foreground">
              Choose a photo to start
            </div>
          )}

          {sourceUrl ? (
            <Image
              width={1}
              height={1}
              src={sourceUrl}
              alt=""
              className="hidden"
              onLoad={(event) => void onImageLoad(event.currentTarget)}
              unoptimized
            />
          ) : null}
        </div>

        <div className="space-y-2">
          <label
            htmlFor="therapist-photo-zoom"
            className="text-xs text-muted-foreground"
          >
            Zoom
          </label>
          <input
            id="therapist-photo-zoom"
            type="range"
            min={imageDimensions ? fitToSquare(imageDimensions) : 1}
            max={maxZoom}
            step={0.02}
            value={cropState.zoom}
            onChange={(event) => onZoomChange(event.target.value)}
            className="w-full"
            disabled={disabled || !imageDimensions}
          />
        </div>

        {error ? (
          <p className="text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <Button
          type="button"
          onClick={() => void finalizeCrop()}
          disabled={disabled || !selectedFile || uploading}
        >
          {uploading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <ScissorsSquare className="mr-2 h-4 w-4" />
          )}
          {uploading ? "Saving cropped photo" : "Crop and upload"}
        </Button>
      </div>
    </div>
  );
}
