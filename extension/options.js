(async () => {
  const $ = (id) => document.getElementById(id);
  const lines = (v) => v.split("\n").map((x) => x.trim()).filter(Boolean);
  const s = await getSettings();
  $("keywords").value = s.keywords.join("\n");
  $("exactKeywords").value = (s.exactKeywords || []).join("\n");
  $("excludeKeywords").value = s.excludeKeywords.join("\n");
  $("templates").value = s.templates.join("\n");
  $("minIntervalMinutes").value = s.minIntervalMinutes;
  $("maxPerDay").value = s.maxPerDay;
  $("batchSize").value = s.batchSize;
  $("batchDelaySeconds").value = s.batchDelaySeconds;
  $("skipCommented").checked = !s.recommentOld;
  $("sortRecent").checked = s.sortRecent;
  $("quoteSearch").checked = s.quoteSearch;
  $("autoNextKeyword").checked = s.autoNextKeyword;
  $("sortBy").value = s.sortBy;
  $("minReactions").value = s.minReactions;
  $("minComments").value = s.minComments;
  $("minShares").value = s.minShares;
  $("exactMatch").checked = s.exactMatch;

  $("save").onclick = async () => {
    const newSize = Math.min(200, Math.max(1, +$("batchSize").value || 1));
    if (newSize !== s.batchSize) {
      // Đổi số bài/lần: bỏ phần "còn lại" của lần chạy cũ (Facebook và Threads).
      for (const ns of ["", "th_"]) { const st = await getState(ns); if (st.batchRemaining > 0) { st.batchRemaining = 0; await saveState(st, ns); } }
      s.batchSize = newSize;
    }
    await saveSettings({
      keywords: lines($("keywords").value),
      exactKeywords: lines($("exactKeywords").value),
      excludeKeywords: lines($("excludeKeywords").value),
      templates: lines($("templates").value),
      minIntervalMinutes: Math.max(1, +$("minIntervalMinutes").value || 1),
      maxPerDay: Math.max(1, +$("maxPerDay").value || 1),
      batchSize: Math.min(200, Math.max(1, +$("batchSize").value || 1)),
      batchDelaySeconds: Math.max(30, +$("batchDelaySeconds").value || 300),
      recommentOld: !$("skipCommented").checked,
      sortRecent: $("sortRecent").checked,
      quoteSearch: $("quoteSearch").checked,
      autoNextKeyword: $("autoNextKeyword").checked,
      sortBy: $("sortBy").value,
      minReactions: Math.max(0, +$("minReactions").value || 0),
      minComments: Math.max(0, +$("minComments").value || 0),
      minShares: Math.max(0, +$("minShares").value || 0),
      exactMatch: $("exactMatch").checked
    });
    $("saved").textContent = "Đã lưu ✓";
    setTimeout(() => ($("saved").textContent = ""), 2000);
  };
  $("reset").onclick = async () => {
    for (const ns of ["", "th_"]) { // Facebook và Threads
      const st = await getState(ns);
      st.countToday = 0; st.lastCommentAt = 0; st.lastBatchAt = 0; st.batchRemaining = 0; st.pendingToday = 0; st.hiddenToday = 0;
      await saveState(st, ns);
    }
    $("saved").textContent = "Đã đặt lại bộ đếm ✓";
  };
})();
