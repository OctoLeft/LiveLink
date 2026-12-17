(function () {
  const feed = /^https:\/\/edith\.xiaohongshu\.com\/api\/sns\/(?:v1\/note\/imagefeed|v2\/note\/feed)(?:\?|$)/i;
  const cdn = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*(?:xhscdn\.com|rednotecdn\.com)(?::443)?(?:[/?]|$)/i;
  const noteID = /^[a-f0-9]{24}$/i;
  const stillFileID = /^[a-z0-9_][a-z0-9_.-]*(?:\/[a-z0-9_][a-z0-9_.-]*)*$/i;

  function mediaURLs(image) {
    const stream = image?.live_photo?.media?.stream;
    const urls = [];
    for (const codec of ["h265", "h264"]) {
      if (!Array.isArray(stream?.[codec])) continue;
      for (const variant of stream[codec]) {
        const masterURL = variant?.master_url;
        if (typeof masterURL !== "string") continue;
        const url = masterURL.replace(/^http:/i, "https:");
        if (!cdn.test(url) || /[\x00-\x20\x7f\\#]/.test(url)) {
          continue;
        }
        if (!urls.includes(url)) urls.push(url);
        if (urls.length === 3) return urls;
      }
    }
    return urls;
  }

  function noteTime(note) {
    for (const raw of [note.time, note.create_time, note.publish_time]) {
      const value = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
      if (Number.isSafeInteger(value) && value > 0) return value;
    }
    return null;
  }

  try {
    if (!feed.test($request.url) || typeof $response.body !== "string") return;
    const note = JSON.parse($response.body)?.data?.[0]?.note_list?.[0];
    if (!Array.isArray(note?.images_list)) return;
    const id = [note.note_id, note.id].find(
      (value) => typeof value === "string" && value.length === 24 && noteID.test(value)
    );
    if (!id) return;

    const items = [];
    note.images_list.forEach((image, offset) => {
      const urls = mediaURLs(image);
      if (!urls.length) return;
      const file = image?.file_id;
      items.push({
        index: offset + 1,
        file: typeof file === "string" && !/\s/.test(file) && stillFileID.test(file) ? file : "",
        urls,
      });
    });
    if (!items.length) return;

    const payload = { id: id.toLowerCase(), time: noteTime(note), items };
    $notification.post("LiveLink", "", "轻点复制实况照片信息", {
      action: "clipboard",
      text: "LL1:" + encodeURIComponent(JSON.stringify(payload)),
    });
  } catch {
    // Leave malformed or unsupported responses alone.
  } finally {
    $done({});
  }
})();
