// Shared by the control and setup pages
const $ = id => document.getElementById(id);

const log = (text, className) => {
  const line = document.createElement("div");
  line.textContent = text;
  if (className) line.className = className;
  $("log").append(line);
  $("log").scrollTop = $("log").scrollHeight;
};

const request = async (path, options) => {
  const response = await fetch(path, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
};

const get = path => request(path);

const post = (path, body = {}) =>
  request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

const send = async command => {
  log(`> ${command}`, "sent");
  const response = await post("/api/command", { command });
  log(`< ${response.raw}`);
  return response;
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Remember whether the log is shown
{
  const panel = $("log-panel");
  const key = `log-open:${location.pathname}`;
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null) panel.open = saved === "true";
  } catch (e) {}
  panel.addEventListener("toggle", () => {
    try {
      localStorage.setItem(key, panel.open);
    } catch (e) {}
    $("log").scrollTop = $("log").scrollHeight;
  });
}
