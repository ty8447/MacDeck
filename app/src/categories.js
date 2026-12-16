// The list of plugins has no categories, so these come from each plugin's name and description. A plugin can be in two.
const PLUGIN_GROUPS = [
  ['Music and sound', /audio|volume|mute\b|spotify|feishin|cider|foobar|mediamonkey|last\.?fm|ytmd|youtube music|goxlr|voicemeeter|vban|\bmidi|reaper|totalmix|openwave|openxlr|\bstem\b|\bsound|visuali[sz]er|linux media|now playing|ultraschall|\bdhd\b|media player|\bmotu\b|volume, media/],
  ['Streaming', /\bobs\b|twitch|firebot|\bxsplit|vtube|warudo|on air|screen recorder|sharex|youtube ticker|\btts\b|litra|key light|live ?split|streaming/],
  ['Games', /\bgames?\b|steam\b|steamscroll|minecraft|rocket league|bakkes|star citizen|fivem|destiny|helldivers|league|dota|cookie|whack|flight|vatis|trackaudio|simracing|war thunder|formula 1|xinput|xbox|dddice|material deck|\bpvp\b|\bdice\b|mccontrol|effectmc|autoclicker/],
  ['Calls and chat', /discord|teams(peak|navigator)|\bmeet\b|slack|mattermost|workplace|busylight|tacto|solrock|twitchat/],
  ['Lights and smart home', /\bhue\b|govee|lifx|nanoleaf|wled|\blights?\b|litra|home ?assistant|homebridge|switchbot|sensibo|tado\b|ifttt|mqtt|node-red|roku|universal devices|infrared|\bir\b|busylight|tesla|bluetooth le/],
  ['Computer', /\bcpu\b|\bgpu\b|hwinfo|hardware|sensor|system info|monitor(ing)? (sensor|brightness|metrics)|redline|fan profile|window|display settings|file ?explorer|app (switcher|launcher)|finder|macos controls|awake|stand-?by|bluetooth|clipboard|magnifier|colou?r picker|brightness|airplane|amphetamine|keyboard maestro|sendkey|uinput|kde connect|keepass|bitwarden|\bgraphs?\b/],
  ['Time and work', /clock|timer|countdown|stopwatch|alarm|reminder|\bi?cal\b|calendar|datetime|toggl\b|harvest|billable|time track|wakatime|jira|youtrack|obsidi|linkwarden|apple mail|counter|japanese review/],
  ['Programming', /github|devops|pipeline|docker|visual studio|jetbrains|intellij|xcode|unity|godot|\bscripts?\b|scriptdeck|terminal command|shell command|rotary generic|repository|api (monkey|request)|web requests|http|websocket|udp|wakatime|opencode|openrouter|agent status|uptime kuma|pi-?hole/],
  ['News and numbers', /weather|crypto|stock|ticker|price|credits|\bmy ip\b|flight tracker|server status|uptime kuma|asset values|usage on a key/],
];
function pluginGroups(p) {
  // "Stream Deck" is in nearly every text and says nothing
  const text = `${p.name} | ${p.description || ''}`.toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/(elgato'?s? )?stream ?(deck|dock)s?\b|open ?deck|elgato/g, ' ');
  const g = PLUGIN_GROUPS.filter(([, r]) => r.test(text)).map((x) => x[0]);
  return g.length ? g : ['Other'];
}
