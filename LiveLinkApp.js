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
    const list = Array.isArray(image.info_list) ? image.info_list.map(x => x?.url) : [];
    for (const raw of [image.url_default, image.url, image.url_pre, image.url_size_large, ...list]) {
      const path = safe(raw).replace(cdn, "").split(/[?!]/)[0];
      const match = path.match(/(?:^|\/)((?:(?:note_pre_post_uhdr|notes_pre_post|note_pre_post|notes_pre_post_uhdr)\/)?1040[a-zA-Z0-9_-]{16,})$/);
      if (match && valid.test(match[1])) return match[1];
    }
    return typeof image.file_id === "string" && valid.test(image.file_id) ? image.file_id : "";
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
      const stream = image?.live_photo?.media?.stream;
      if (!stream) return;
      const choices = [];
      for (const key of ["h265","h264"]) {
        if (!Array.isArray(stream[key])) continue;
        for (const v of stream[key]) {
          const url = safe(v?.master_url);
          if (url && !choices.some(x=>x.url===url)) choices.push({url,area:(v.width*v.height)||0,silent:Number(v.audio_channels)===0});
        }
      }
      choices.sort((a,b)=>Number(a.silent)-Number(b.silent)||b.area-a.area);
      if (choices.length) items.push({index:offset+1,file:original(image),urls:choices.slice(0,3).map(v=>v.url)});
    });
    if (!items.length) return;
    const data=encodeURIComponent(JSON.stringify({id:id.toLowerCase(),time,items}));
    const title=items.length+" 张实况照片";
    const options=data.length>24000 ? {action:"clipboard",text:"LL1:"+data} : {action:"open-url",url:"livelinkxhs://import#"+data};
    $notification.post("LiveLink",title,options.action==="clipboard"?"轻点复制，再到 LiveLink 粘贴":"轻点打开，准备高清原声实况",options);
  } catch {} finally { $done({}); }
})();
