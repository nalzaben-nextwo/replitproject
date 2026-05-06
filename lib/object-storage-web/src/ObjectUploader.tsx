import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import Uppy from "@uppy/core";
import type { UppyFile, UploadResult } from "@uppy/core";
import DashboardModal from "@uppy/react/dashboard-modal";
import "@uppy/core/css/style.min.css";
import "@uppy/dashboard/css/style.min.css";
import AwsS3 from "@uppy/aws-s3";

interface ObjectUploaderProps {
  maxNumberOfFiles?: number;
  maxFileSize?: number;
  /**
   * Function to get upload parameters for each file.
   * IMPORTANT: This receives the file object - use file.name, file.size, file.type
   * to request per-file presigned URLs from your backend.
   *
   * If `objectPath` is included in the returned value, the component will
   * automatically call the server-side verify endpoint (`storageBasePath +
   * /uploads/verify`) after each successful upload, enforcing size/content-type
   * policy before the upload is considered complete.
   */
  onGetUploadParameters: (
    file: UppyFile<Record<string, unknown>, Record<string, unknown>>
  ) => Promise<{
    method: "PUT";
    url: string;
    headers?: Record<string, string>;
    /** objectPath returned by /storage/uploads/request-url. Include to enable post-upload verification. */
    objectPath?: string;
  }>;
  onComplete?: (
    result: UploadResult<Record<string, unknown>, Record<string, unknown>>
  ) => void;
  /**
   * Base path for storage API routes (default: "/api/storage").
   * Used to call the `/uploads/verify` endpoint after successful uploads.
   */
  storageBasePath?: string;
  buttonClassName?: string;
  children: ReactNode;
}

/**
 * A file upload component that renders as a button and provides a modal interface for
 * file management.
 *
 * Features:
 * - Renders as a customizable button that opens a file upload modal
 * - Provides a modal interface for:
 *   - File selection
 *   - File preview
 *   - Upload progress tracking
 *   - Upload status display
 * - Automatic post-upload verification: if `onGetUploadParameters` returns an
 *   `objectPath`, the component calls the server-side verify endpoint to enforce
 *   size/content-type policy before the upload is accepted.
 *
 * The component uses Uppy v5 under the hood to handle all file upload functionality.
 * All file management features are automatically handled by the Uppy dashboard modal.
 *
 * @param props - Component props
 * @param props.maxNumberOfFiles - Maximum number of files allowed to be uploaded
 *   (default: 1)
 * @param props.maxFileSize - Maximum file size in bytes (default: 10MB)
 * @param props.onGetUploadParameters - Function to get upload parameters for each file.
 *   Receives the UppyFile object with file.name, file.size, file.type properties.
 *   Use these to request per-file presigned URLs from your backend. Returns method,
 *   url, optional headers, and optional objectPath for post-upload verification.
 * @param props.onComplete - Callback function called when upload is complete.
 * @param props.storageBasePath - Base path for storage routes (default: "/api/storage").
 * @param props.buttonClassName - Optional CSS class name for the button
 * @param props.children - Content to be rendered inside the button
 */
export function ObjectUploader({
  maxNumberOfFiles = 1,
  maxFileSize = 10485760,
  onGetUploadParameters,
  onComplete,
  storageBasePath = "/api/storage",
  buttonClassName,
  children,
}: ObjectUploaderProps) {
  const onCompleteRef = useRef(onComplete);
  const onGetUploadParametersRef = useRef(onGetUploadParameters);
  const storageBasePathRef = useRef(storageBasePath);
  useEffect(() => { onCompleteRef.current = onComplete; }, [onComplete]);
  useEffect(() => { onGetUploadParametersRef.current = onGetUploadParameters; }, [onGetUploadParameters]);
  useEffect(() => { storageBasePathRef.current = storageBasePath; }, [storageBasePath]);

  /** Maps Uppy file ID → objectPath for post-upload verification. */
  const objectPathMapRef = useRef<Map<string, string>>(new Map());

  const [showModal, setShowModal] = useState(false);
  const [uppy] = useState(() =>
    new Uppy({
      restrictions: {
        maxNumberOfFiles,
        maxFileSize,
      },
      autoProceed: false,
    })
      .use(AwsS3, {
        shouldUseMultipart: false,
        getUploadParameters: async (file) => {
          const params = await onGetUploadParametersRef.current(file);
          if (params.objectPath) {
            objectPathMapRef.current.set(file.id, params.objectPath);
          }
          return { method: params.method, url: params.url, headers: params.headers };
        },
      })
      .on("upload-success", async (file, _response) => {
        if (!file) return;
        const objectPath = objectPathMapRef.current.get(file.id);
        if (!objectPath) return;
        try {
          const res = await fetch(`${storageBasePathRef.current}/uploads/verify`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ objectPath }),
          });
          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            const reason = body.error ?? res.statusText;
            console.error("Upload verification failed:", reason);
            uppy.setFileState(file.id, {
              error: `Server rejected upload: ${reason}`,
              progress: { uploadComplete: false, uploadStarted: Date.now(), percentage: 0, bytesUploaded: 0, bytesTotal: file.size },
            });
            uppy.emit("upload-error", uppy.getFile(file.id)!, new Error(reason));
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Verification request failed";
          console.error("Upload verification request failed:", err);
          uppy.setFileState(file.id, {
            error: msg,
            progress: { uploadComplete: false, uploadStarted: Date.now(), percentage: 0, bytesUploaded: 0, bytesTotal: file.size },
          });
          uppy.emit("upload-error", uppy.getFile(file.id)!, err instanceof Error ? err : new Error(msg));
        } finally {
          objectPathMapRef.current.delete(file.id);
        }
      })
      .on("complete", (result) => {
        onCompleteRef.current?.(result);
      })
  );

  return (
    <div>
      <button onClick={() => setShowModal(true)} className={buttonClassName}>
        {children}
      </button>

      <DashboardModal
        uppy={uppy}
        open={showModal}
        onRequestClose={() => setShowModal(false)}
        proudlyDisplayPoweredByUppy={false}
      />
    </div>
  );
}
