(async () => {
  const $ = (id) => document.getElementById(id);
  const lines = (v) => v.split("\n").map((x) => x.trim()).filter(Boolean);
  const s = await getSettings();
  $("keywords").value = s.keywords.join("\n");
  $("excludeKeywords").value = s.excludeKeywords.join("\n");
  $("templates").value = s.templates.join("\n");
  $("minIntervalMinutes").value = s.minIntervalMinutes;
  $("maxPerDay").value = s.maxPerDay;
  $("skipCommented").checked = s.skipCommented;

  $("save").onclick = async () => {
    await saveSettings({
      keywords: lines($("keywords").value),
      excludeKeywords: lines($("excludeKeywords").value),
      templates: lines($("templates").value),
      minIntervalMinutes: Math.max(1, +$("minIntervalMinutes").value || 1),
      maxPerDay: Math.max(1, +$("maxPerDay").value || 1),
      skipCommented: $("skipCommented").checked
    });
    $("saved").textContent = "Đã lưu ✓";
    setTimeout(() => ($("saved").textContent = ""), 2000);
  };
  $("reset").onclick = async () => {
    const st = await getState();
    st.countToday = 0; st.lastCommentAt = 0;
    await saveState(st);
    $("saved").textContent = "Đã đặt lại bộ đếm ✓";
  };
})();
