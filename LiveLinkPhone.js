(function () {
  const feedRoute = /^https:\/\/edith\.xiaohongshu\.com\/api\/sns\/(?:v1\/note\/imagefeed|v2\/note\/feed)(?:\?|$)/i;
  const saveRoute = /^https:\/\/edith\.xiaohongshu\.com\/api\/sns\/v1\/note\/live_photo\/save(?:\?|$)/i;
  const cdn = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*(?:xhscdn\.com|rednotecdn\.com)(?::443)?(?:[/?]|$)/i;
  const resizeQuery = /^imageView2\/2(?:\/(?:w|h)\/\d+){1,2}(?:\/format\/(?:jpe?g|png|webp|avif))?(?:&redImage\/frame\/0)?$/;
  const cacheKey = "LiveLinkPhone.cache.v1";
  const lifetime = 30 * 60 * 1000;
  const capacity = 100;

  function mediaURL(value) {
    if (typeof value !== "string" || /[\x00-\x20\x7f\\#]/.test(value)) return "";
    const url = value.replace(/^http:/i, "https:");
    return cdn.test(url) ? url : "";
  }

  function identifier(value) {
    return typeof value === "string" && value.length > 0 && !/\s/.test(value);
  }

  function dimension(value) {
    const size = Number(value);
    return Number.isSafeInteger(size) && size > 0 ? size : 0;
  }

  function bestStream(stream) {
    const candidates = [];
    for (const codec of ["h265", "h264"]) {
      if (!Array.isArray(stream?.[codec])) continue;
      for (const variant of stream[codec]) {
        const url = mediaURL(variant?.master_url);
        if (!url) continue;
        const width = dimension(variant.width);
        const height = dimension(variant.height);
        candidates.push({
          url,
          silent: variant.audio_channels === 0 || variant.audio_channels === "0",
          area: width * height,
          edge: Math.max(width, height),
        });
      }
    }
    const audible = candidates.filter(candidate => !candidate.silent);
    const eligible = audible.length ? audible : candidates;
    eligible.sort((a, b) => b.area - a.area || b.edge - a.edge);
    return eligible[0]?.url;
  }

  function readCache(now) {
    try {
      const entries = JSON.parse($persistentStore.read(cacheKey));
      if (Array.isArray(entries)) {
        return new Map(entries
          .filter(entry => identifier(entry?.fileID) && mediaURL(entry.url)
            && entry.expires > now && entry.expires <= now + lifetime)
          .slice(-capacity)
          .map(entry => [entry.fileID, entry]));
      }
    } catch {
      // Treat unavailable or malformed storage as empty.
    }
    return new Map();
  }

  function saveCache(cache) {
    $persistentStore.write(JSON.stringify(Array.from(cache.values()).slice(-capacity)), cacheKey);
  }

  function enhanceStill(image) {
    let changed = false;
    const bounds = {
      w: dimension(image.original_width) || dimension(image.width),
      h: dimension(image.original_height) || dimension(image.height),
    };
    for (const field of ["url_default", "url", "url_pre"]) {
      const url = mediaURL(image[field]);
      const split = url.indexOf("?");
      if (split < 0) continue;
      const path = url.slice(0, split);
      const query = url.slice(split + 1);
      if (!resizeQuery.test(query) || /(?:[/%;](?:sign(?:ature)?|token|auth)[_=/-])/i.test(path)) {
        continue;
      }
      const resized = query.replace(/\/(w|h)\/(\d+)/g, (part, axis, size) =>
        bounds[axis] > Number(size) ? "/" + axis + "/" + bounds[axis] : part
      );
      if (resized === query) continue;
      image[field] = path + "?" + resized;
      changed = true;
    }
    return changed;
  }

  function handleFeed(body, now) {
    const images = body?.data?.[0]?.note_list?.[0]?.images_list;
    if (!Array.isArray(images)) return false;
    const cache = readCache(now);
    const urls = new Set();
    let changed = false;
    for (const image of images) {
      if (!image || typeof image !== "object") continue;
      if (enhanceStill(image)) changed = true;
      const media = image.live_photo?.media;
      const url = bestStream(media?.stream);
      if (!url) continue;
      urls.add(url);
      const fileID = image.live_photo_file_id;
      if (!identifier(fileID)) continue;
      const videoID = identifier(media.video_id) ? media.video_id : null;
      const previous = cache.get(fileID);
      const ambiguous = Boolean(previous?.ambiguous
        || (previous?.videoID && videoID && previous.videoID !== videoID));
      cache.delete(fileID);
      cache.set(fileID, { fileID, videoID, url, expires: now + lifetime, ambiguous });
    }
    if (urls.size) {
      try {
        saveCache(cache);
      } catch {
        // Clipboard actions remain available if local storage cannot be written.
      }
      try {
        $notification.post("LiveLink", "", "轻点复制实况视频链接", {
          action: "clipboard",
          text: Array.from(urls).join("\n"),
        });
      } catch {
        // Sending a notification is optional.
      }
    }
    return changed;
  }

  function handleSave(body, now) {
    if (!body || (body.code !== 0 && body.success !== true)
        || (body.code !== undefined && body.code !== 0)
        || (body.success !== undefined && body.success !== true)
        || !Array.isArray(body.data?.datas)) {
      return false;
    }
    const cache = readCache(now);
    let changed = false;
    for (const row of body.data.datas) {
      if (!identifier(row?.file_id) || typeof row.url !== "string" || !row.url.trim()
          || (row.code !== undefined && row.code !== 0)
          || (row.success !== undefined && row.success !== true)) {
        continue;
      }
      const entry = cache.get(row.file_id);
      if (!entry || (row.video_id == null ? entry.ambiguous : row.video_id !== entry.videoID)) {
        continue;
      }
      const url = mediaURL(entry.url);
      if (url && url !== row.url) {
        row.url = url;
        changed = true;
      }
    }
    return changed;
  }

  let result = {};
  try {
    const url = $request.url;
    const feed = feedRoute.test(url);
    if ((!feed && !saveRoute.test(url)) || typeof $response.body !== "string") return;
    if ($response.status !== undefined && !/^2\d\d$/.test(String($response.status))) return;
    const body = JSON.parse($response.body);
    const now = Date.now();
    const changed = feed ? handleFeed(body, now) : handleSave(body, now);
    if (changed) result = { body: JSON.stringify(body) };
  } catch {
    // Preserve malformed responses.
  } finally {
    $done(result);
  }
})();
