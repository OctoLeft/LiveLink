(function () {
  const route = /^https:\/\/edith\.xiaohongshu\.com\/api\/sns\/(?:v1\/note\/imagefeed|v2\/note\/feed)(?:\?|$)/i;
  const cdn = /^https:\/\/(?:[a-z0-9-]+\.)*(?:xhscdn\.com|rednotecdn\.com)(?::443)?\//i;
  function safe(value) {
    if (typeof value !== "string" || /[\s\\#\x00-\x1f]/.test(value)) return "";
    const url = value.replace(/^http:/i, "https:");
    return cdn.test(url) ? url : "";
  }
  function original(image) {
    const valid = /^(?:[A-Za-z0-9_-]+\/){0,4}[A-Za-z0-9_-]{16,120}$/;
    if (typeof image?.file_id === "string" && valid.test(image.file_id)) return image.file_id;
    const list = Array.isArray(image?.info_list) ? image.info_list.map(x => x?.url) : [];
    for (const raw of [image?.url_size_large, image?.url_default, image?.url, ...list, image?.url_pre]) {
      const path = safe(raw).replace(cdn, "").split(/[?!]/)[0];
      if (!path) continue;
      const stripped = path.replace(/^\d{10,14}\/[0-9a-f]{16,}\//i, "");
      if (stripped !== path && valid.test(stripped)) return stripped;
      const match = path.match(/(?:^|\/)((?:(?:note_pre_post_uhdr|notes_pre_post|note_pre_post|notes_pre_post_uhdr|notes_pre_post_hdr|note_pre_post_hdr|spectrum)\/)?1040[a-zA-Z0-9_-]{16,})$/);
      if (match && valid.test(match[1])) return match[1];
    }
    return "";
  }
  function imageFallbacks(image) {
    const list = Array.isArray(image?.info_list)
      ? [...image.info_list].sort((a, b) => Number(/PRV/i.test(a?.image_scene || "")) - Number(/PRV/i.test(b?.image_scene || ""))).map(x => x?.url)
      : [];
    const urls = [];
    for (const raw of [image?.url_size_large, image?.url_default, image?.url, ...list, image?.url_pre]) {
      const url = safe(raw);
      if (url && !urls.includes(url)) urls.push(url);
      if (urls.length >= 3) break;
    }
    return urls;
  }
  try {
    if (!route.test($request.url)) return;
    const note = JSON.parse($response.body)?.data?.[0]?.note_list?.[0];
    if (!Array.isArray(note?.images_list)) return;
    const id = [note.note_id, note.id].find(v => typeof v === "string" && /^[0-9a-f]{24}$/i.test(v));
    const time = [note.time,note.create_time,note.publish_time].map(Number).find(v => Number.isSafeInteger(v) && v>1262304000);
    if (!id || !time) return;
    const items = [];
    note.images_list.slice(0,50).forEach((image,offset) => {
      const file = original(image);
      const images = imageFallbacks(image);
      const stream = image?.live_photo?.media?.stream;
      const choices = [];
      if (stream) {
        for (const key of ["h265","h264"]) {
          if (!Array.isArray(stream[key])) continue;
          for (const v of stream[key]) {
            const url = safe(v?.master_url);
            if (url && !choices.some(x=>x.url===url)) choices.push({url,area:(v.width*v.height)||0,silent:Number(v.audio_channels)===0});
          }
        }
        choices.sort((a,b)=>Number(a.silent)-Number(b.silent)||b.area-a.area);
      }
      const urls = choices.slice(0,3).map(v=>v.url);
      if (!file && !images.length && !urls.length) return;
      const entry = {index:offset+1,file,urls};
      if (images.length) entry.images = images;
      items.push(entry);
    });
    const liveCount=items.filter(x=>x.urls.length>0).length;
    if (!liveCount) return;
    const words = (value, limit) => typeof value === "string" ? Array.from(value.trim()).slice(0, limit).join("") : "";
    const manifest = {id:id.toLowerCase(),time,items};
    const name = words(note.title, 200), text = words(note.desc, 3000), user = words(note.user?.nickname || note.user?.name, 100);
    const link = [note.share_info?.link, note.shareInfo?.link].find(v => typeof v === "string" && v.length < 1000
      && /^https?:\/\/(?:[a-z0-9-]+\.)*(?:xiaohongshu\.com|xhslink\.com|xhslink\.cn)\/\S+$/i.test(v));
    if (name) manifest.title = name;
    if (text) manifest.desc = text;
    if (user) manifest.user = user;
    if (link) manifest.link = link;
    const data=encodeURIComponent(JSON.stringify(manifest));
    const photoCount=items.length-liveCount;
    const title=photoCount ? `${liveCount} 张实况 · ${photoCount} 张照片` : `${liveCount} 张实况`;
    const options=data.length>24000 ? {action:"clipboard",text:"https://www.xiaohongshu.com/discovery/item/"+id.toLowerCase()+"\nLL1:"+data} : {action:"open-url",url:"chipmunk://import#"+data};
    $notification.post("Chipmunk",title,options.action==="clipboard"?"轻点复制，再打开 Chipmunk":"轻点在 Chipmunk 中查看并下载",options);
  } catch {} finally { $done({}); }
})();
