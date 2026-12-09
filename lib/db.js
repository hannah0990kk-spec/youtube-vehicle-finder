/* =========================================================================
 * lib/db.js — IndexedDB 本地持久化
 *  - channels : 频道完整分析结果（命中缓存时秒开）
 *  - videos   : 单视频描述 / 字幕缓存（增量更新时避免重复抓取）
 *  - meta     : 杂项配置
 * 数据全部留在本机，不上传、不经过任何第三方服务。
 * ========================================================================= */
(function () {
  "use strict";
  const VF = (globalThis.VF = globalThis.VF || {});
  const DB = (VF.db = {});
  const NAME = "vf-automotive-finder";
  const VERSION = 1;
  let _db = null;

  DB.CACHE_TTL = 24 * 60 * 60 * 1000; // 24 小时

  DB.open = function () {
    if (_db) return Promise.resolve(_db);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("channels")) db.createObjectStore("channels", { keyPath: "channelId" });
        if (!db.objectStoreNames.contains("videos")) {
          const s = db.createObjectStore("videos", { keyPath: "videoId" });
          s.createIndex("channelId", "channelId", { unique: false });
        }
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
      };
      req.onsuccess = () => { _db = req.result; resolve(_db); };
      req.onerror = () => reject(req.error);
    });
  };

  function tx(store, mode, fn) {
    return DB.open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      const req = fn(s);
      let result;
      if (req && req.onsuccess !== undefined) {
        req.onsuccess = () => { result = req.result; };
      }
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }
  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  DB.getChannel = (id) => tx("channels", "readonly", (s) => s.get(id));
  DB.putChannel = (record) => tx("channels", "readwrite", (s) => s.put(record));
  DB.listChannels = () => tx("channels", "readonly", (s) => s.getAll());
  DB.deleteChannel = (id) => tx("channels", "readwrite", (s) => s.delete(id));

  DB.getVideo = (id) => tx("videos", "readonly", (s) => s.get(id));
  DB.putVideo = (record) => tx("videos", "readwrite", (s) => s.put(record));
  DB.getVideos = (ids) => DB.open().then((db) => Promise.all(ids.map((id) => {
    const t = db.transaction("videos", "readonly");
    return reqToPromise(t.objectStore("videos").get(id));
  })));

  DB.getMeta = (k) => tx("meta", "readonly", (s) => s.get(k));
  DB.setMeta = (k, value) => tx("meta", "readwrite", (s) => s.put({ key: k, value }));

  DB.clearAll = () => DB.open().then((db) => Promise.all(["channels", "videos"].map((store) =>
    new Promise((resolve, reject) => {
      const t = db.transaction(store, "readwrite");
      t.objectStore(store).clear();
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    }))));
})();
