"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { getEmbedUrl, isDirectMediaUrl, safeVideoUrl } from "@/lib/videoEmbed";
import { Icon } from "@/components/Icon";
import "./VideoPlayer.css";

/**
 * The exercise library's video preview.
 *
 * Exercise videos live in R2 and play in the browser's own `<video>` element —
 * no viewer application, no script, seeking is native. Google Drive is not
 * played anywhere in the site; its link survives only in the PDF.
 *
 *   1. Before the player is asked for, the still is the video's own first
 *      frame: a `<video>` that loads metadata only, pointed a tenth of a second
 *      in (`#t=0.1`, which iOS needs before it paints a frame at all).
 *   2. A media file then plays in place.
 *   3. Anything that is not a media file — a link pasted before the move — is
 *      framed, as it always was.
 *
 * `preload` is the one thing a caller needs to decide, because it depends on
 * how many of these are on the screen at once — see the prop.
 */
export default function VideoPlayer({
  url,
  title,
  preload = "auto",
  maxHeight = "70vh",
  deferFrame = false,
}: {
  url: string;
  title?: string;
  /** "auto" for a player the viewer opened on purpose and is about to watch;
   *  "metadata" for one of many sitting in a list, where fetching every video
   *  in full is the cost the list cannot afford. */
  preload?: "auto" | "metadata";
  /** A ceiling on the player's height, published as `--vp-max-h` and spent by
   *  the stylesheet as a width cap at 16/9. At that ratio it works out wider
   *  than any container here and so never binds. The one frame that is not
   *  16/9 — the trainee's list on a phone — deliberately ignores it and takes
   *  the card's full width, carrying its own ceiling instead; see `.wl-video`
   *  in workout-log.css. */
  maxHeight?: string;
  /** يُظهر الصورة المصغّرة وزر تشغيل فقط، ولا يُحمَّل المشغّل إلا عند لمس
   *  الفيديو نفسه. للقائمة التي فيها فيديو تحت كل تمرين، حتى لا تُحمَّل
   *  كل الفيديوهات معاً على الهاتف. */
  deferFrame?: boolean;
}) {
  const embedUrl = getEmbedUrl(url);

  /* A media file is the one thing that can go straight into a `<video>`. */
  const directUrl = isDirectMediaUrl(url) ? safeVideoUrl(url) : null;

  /* Anything else was an iframe already and starts as one. */
  const [useFrame, setUseFrame] = useState(!directUrl);
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(!deferFrame);
  /* Width over height, once something has said what it is. Published as
     `--vp-ratio` below; which viewport actually spends it is the stylesheet's
     decision — see the note above the style. */
  const [aspect, setAspect] = useState<number | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  /* The still is measured as well as shown: these clips are filmed on a phone
     and are overwhelmingly portrait, so a 16/9 frame spent most of itself on
     bars beside the exercise. */
  const measure = (el: HTMLVideoElement) => {
    if (el.videoWidth > 0 && el.videoHeight > 0) {
      setAspect(el.videoWidth / el.videoHeight);
    }
  };

  /* A stalled request is the case an `error` event does not cover: no bytes,
     no failure, no end to the waiting. Eight seconds with `readyState` still
     at 0 means not one byte of metadata arrived, which does not improve by
     being waited on — hand it to the viewer instead. Anything past 0 is
     loading normally and is left alone however slow the rest of it is. */
  useEffect(() => {
    if (useFrame || !started) return;
    const timer = setTimeout(() => {
      if (videoRef.current?.readyState === 0) {
        setReady(false);
        setUseFrame(true);
      }
    }, 8000);
    return () => clearTimeout(timer);
  }, [useFrame, started]);

  /* The caller decides what to say about a link that may not be framed; this
     renders nothing rather than an empty stage. */
  if (!embedUrl) return null;

  /* Two numbers are handed to the stylesheet; neither one picks the frame.
   *
   * 16/9 for every clip, whatever shape it was filmed in, is still the default
   * and still the deliberate trade: the library is filmed on a phone and is
   * portrait — six clips sampled from `exercises.video_url` measured 640x1138
   * each — so a uniform frame letterboxes them, with `object-fit: contain`.
   * That buys one frame
   * size across the panel and the dashboard, and the alternative, filling the
   * width, is only reachable by cropping away two thirds of a portrait frame.
   *
   * What it does not buy is a phone. There the 16/9 box is the card's width by
   * about 150px tall, and a portrait clip inside it is a strip. So the ratio
   * `aspect` measured is published rather than spent, and a stylesheet rule
   * narrow enough to know which screen it is on may reach for it: the trainee's
   * workout list does, under `.wl-video` in workout-log.css. Nothing else does,
   * which is why the panel's previews are the size they were.
   *
   * These were inline `aspectRatio` and `maxWidth` — the same values the CSS
   * now computes from the pair — and inline is exactly what no media query can
   * override, which is why they are variables instead. */
  const ratio = aspect ?? 16 / 9;

  return (
    <div
      className="vp-stage"
      style={
        {
          "--vp-ratio": ratio.toFixed(4),
          "--vp-max-h": maxHeight,
        } as CSSProperties
      }
    >
      {!started ? (
        <button
          type="button"
          className="vp-start"
          onClick={() => setStarted(true)}
          aria-label={title ? `تشغيل فيديو ${title}` : "تشغيل الفيديو"}
        >
          {directUrl && (
            <video
              className="vp-poster"
              src={`${directUrl}#t=0.1`}
              preload="metadata"
              muted
              playsInline
              aria-hidden="true"
              tabIndex={-1}
              onLoadedMetadata={(e) => measure(e.currentTarget)}
            />
          )}
          <span className="vp-play" aria-hidden="true">
            <Icon name="play_circle" />
          </span>
        </button>
      ) : useFrame ? (
        <iframe
          className="vp-media"
          src={embedUrl}
          title={title}
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
          /* Costs nothing where one of these is alone in a dialog, and saves a
             whole viewer application per off-screen exercise where a workout
             day renders one under every row. */
          loading="lazy"
          onLoad={() => setReady(true)}
        />
      ) : (
        <video
          ref={videoRef}
          className="vp-media"
          /* `#t=0.1` so the frame shown before play is the video's own, on iOS
             too, which otherwise paints nothing until it plays. */
          src={`${directUrl!}#t=0.1`}
          title={title}
          controls
          playsInline
          /* Only where the viewer already tapped the still to get here. */
          autoPlay={deferFrame}
          preload={preload}
          onLoadedMetadata={(e) => {
            measure(e.currentTarget);
            setReady(true);
          }}
          onError={() => {
            setReady(false);
            setUseFrame(true);
          }}
        />
      )}

      {/* Sits over whichever of the two is loading, and leaves as soon as it
          has something to show. `pointer-events: none` keeps the player's own
          controls reachable underneath it. */}
      {started && !ready && (
        <div className="vp-loading">
          <span className="vp-spinner" role="status" aria-label="جاري تحميل الفيديو" />
        </div>
      )}
    </div>
  );
}
