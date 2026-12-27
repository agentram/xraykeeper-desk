import type { Language } from "./messages.ts";
const en = {
  title: "Problems found by the servers",
  since: "{server} · since {time}",
  hidden: "Not known at the moment whether it is still there.",
  silent: "The monitoring of {server} does not work",
  silentNext: "It has given no sign of life for more than 5 minutes. Turn it on again: its settings stay.",
  unknown: "{server} did not say how it is.",
  off: "{server} does not look for problems by itself.",
  old: "{server} has the older monitoring with Prometheus and Grafana, which Desk does not read here. Both together are too much for a small server, so the new one is not offered.",
  unread: "Desk could not ask the servers for their problems.",
  tryAgain: "Try again",
  turnOn: "Turn on monitoring",
  turnOnAgain: "Turn it on again",
  doctor: "Find the cause",
  logs: "Show the logs",
  space: "Free some space",
  target: "Check the site",
  traffic: "Who uses it",
  remove: "Turn off monitoring",
  notice: "New problem: {server}",
  noticePlain: "New problem on a server",
};
const ru: typeof en = {
  title: "Проблемы, которые нашли серверы",
  since: "{server} · с {time}",
  hidden: "Сейчас неизвестно, осталась ли она.",
  silent: "Мониторинг не работает: {server}",
  silentNext: "Больше 5 минут от него нет вестей. Включите его ещё раз: настройки сохранятся.",
  unknown: "{server}: сервер не сообщил, как у него дела.",
  off: "{server}: сервер сам не ищет проблемы.",
  old: "{server}: стоит прежний мониторинг с Prometheus и Grafana, здесь Desk его не читает. Вместе с новым это слишком много для небольшого сервера, поэтому новый не предлагается.",
  unread: "Desk не смог узнать у серверов об их проблемах.",
  tryAgain: "Повторить",
  turnOn: "Включить мониторинг",
  turnOnAgain: "Включить ещё раз",
  doctor: "Найти причину",
  logs: "Показать логи",
  space: "Освободить место",
  target: "Проверить сайт",
  traffic: "Кто его расходует",
  remove: "Выключить мониторинг",
  notice: "Новая проблема: {server}",
  noticePlain: "Новая проблема на сервере",
};
const zh: typeof en = {
  title: "服务器发现的问题",
  since: "{server} · 自 {time}",
  hidden: "目前不清楚问题是否仍然存在。",
  silent: "{server} 的监控未工作",
  silentNext: "超过 5 分钟没有响应。请重新开启：设置会保留。",
  unknown: "{server} 未报告其状态。",
  off: "{server} 不会自行查找问题。",
  old: "{server} 使用带 Prometheus 和 Grafana 的旧监控，Desk 不在此处读取。两者同时运行对小型服务器负担过重，因此不提供新监控。",
  unread: "Desk 未能向服务器查询问题。",
  tryAgain: "重试",
  turnOn: "开启监控",
  turnOnAgain: "重新开启",
  doctor: "查找原因",
  logs: "显示日志",
  space: "释放空间",
  target: "检查网站",
  traffic: "查看使用者",
  remove: "关闭监控",
  notice: "新问题：{server}",
  noticePlain: "服务器出现新问题",
};
export function problemsCopy(language: Language) {
  return { en, ru, zh }[language];
}

/** What is wrong and what to do, for each check of Core 2.6 (internal/monitor/checks.go). */
export const checkTexts: Record<string, Record<Language, [string, string]>> = {
  facts: {
    en: ["The monitoring sees only a part", "Turn it on again: that repairs it, and its settings stay."],
    ru: ["Мониторинг видит только часть", "Включите его ещё раз: это его починит, настройки сохранятся."],
    zh: ["监控只能看到一部分", "请重新开启：这会修复它，设置会保留。"],
  },
  removed: {
    en: ["XrayKeeper is not on this server any more", "If that is right, turn off the monitoring there."],
    ru: ["XrayKeeper на этом сервере больше нет", "Если так и должно быть, выключите там мониторинг."],
    zh: ["此服务器上已没有 XrayKeeper", "如果这是预期的，请关闭那里的监控。"],
  },
  memory: {
    en: ["The memory is almost full", "Look for the cause. If it comes back, the server needs more memory."],
    ru: ["Память почти заполнена", "Найдите причину. Если это повторяется, серверу нужно больше памяти."],
    zh: ["内存几乎已满", "请查找原因。如果反复出现，服务器需要更多内存。"],
  },
  killed: {
    en: ["A program was stopped because the memory was full", "Look for the cause. If it comes back, the server needs more memory."],
    ru: ["Программу остановила система: не хватило памяти", "Найдите причину. Если это повторяется, серверу нужно больше памяти."],
    zh: ["因内存已满，系统停止了一个程序", "请查找原因。如果反复出现，服务器需要更多内存。"],
  },
  disk: {
    en: ["The disk is almost full", "Remove the images of earlier versions. If that is not enough, the server needs a larger disk."],
    ru: ["Диск почти заполнен", "Удалите образы прежних версий. Если этого мало, серверу нужен диск больше."],
    zh: ["磁盘几乎已满", "请删除旧版本的镜像。如果仍不够，服务器需要更大的磁盘。"],
  },
  inodes: {
    en: ["The disk has almost no place for more files", "Remove the images of earlier versions."],
    ru: ["На диске почти нет места для новых файлов", "Удалите образы прежних версий."],
    zh: ["磁盘几乎无法再存放更多文件", "请删除旧版本的镜像。"],
  },
  connections: {
    en: ["The server has almost too many connections", "New ones may not open. Look for the cause."],
    ru: ["На сервере почти предельное число соединений", "Новые могут не открыться. Найдите причину."],
    zh: ["服务器的连接数接近上限", "新连接可能无法建立。请查找原因。"],
  },
  docker: {
    en: ["Docker does not answer", "XrayKeeper runs in Docker, so the VPN may not work. Look for the cause."],
    ru: ["Docker не отвечает", "XrayKeeper работает в Docker, поэтому VPN может не работать. Найдите причину."],
    zh: ["Docker 没有响应", "XrayKeeper 在 Docker 中运行，因此 VPN 可能无法使用。请查找原因。"],
  },
  container: {
    en: ["No program of XrayKeeper runs", "The VPN does not work there. Look for the cause."],
    ru: ["Ни одна программа XrayKeeper не работает", "VPN там не работает. Найдите причину."],
    zh: ["XrayKeeper 的程序均未运行", "那里的 VPN 无法使用。请查找原因。"],
  },
  "container:": {
    en: ["A program of XrayKeeper does not run: {service}", "Its logs often say why."],
    ru: ["Не работает программа XrayKeeper: {service}", "Причина часто видна в её логах."],
    zh: ["XrayKeeper 的一个程序未运行：{service}", "其日志通常会说明原因。"],
  },
  cpu: {
    en: ["The processor is busy all the time", "The VPN can be slow. Look for the cause."],
    ru: ["Процессор всё время занят", "VPN может работать медленно. Найдите причину."],
    zh: ["处理器持续繁忙", "VPN 可能变慢。请查找原因。"],
  },
  "restart-due": {
    en: ["An update waits for a restart of the server", "Restart the server at a quiet time. The VPN is away for a few minutes."],
    ru: ["Обновление ждёт перезагрузки сервера", "Перезагрузите сервер в спокойное время. VPN пропадёт на несколько минут."],
    zh: ["有更新等待服务器重启", "请在空闲时段重启服务器。VPN 会中断几分钟。"],
  },
  updates: {
    en: ["Security updates of the system do not work", "Look for the cause, or ask the person who looks after the server."],
    ru: ["Обновления безопасности системы не ставятся", "Найдите причину или спросите того, кто следит за сервером."],
    zh: ["系统安全更新未生效", "请查找原因，或询问维护该服务器的人员。"],
  },
  agent: {
    en: ["The helper program of XrayKeeper does not answer", "The VPN goes on, but limits and changes of people wait. The logs often say why."],
    ru: ["Служебная программа XrayKeeper не отвечает", "VPN продолжает работать, но лимиты и изменения пользователей ждут. Причина часто видна в логах."],
    zh: ["XrayKeeper 的辅助程序没有响应", "VPN 继续工作，但额度和用户更改会延后。日志通常会说明原因。"],
  },
  xray: {
    en: ["Xray does not answer", "The VPN probably does not work there. The logs often say why."],
    ru: ["Xray не отвечает", "Скорее всего, VPN там не работает. Причина часто видна в логах."],
    zh: ["Xray 没有响应", "那里的 VPN 很可能无法使用。日志通常会说明原因。"],
  },
  "change-errors": {
    en: ["Changes of people did not reach Xray", "Somebody can still have an old access, or not yet a new one. The logs often say why."],
    ru: ["Изменения пользователей не дошли до Xray", "У кого-то может остаться старый доступ или ещё не быть нового. Причина часто видна в логах."],
    zh: ["用户更改未到达 Xray", "某些用户可能仍有旧权限，或尚未获得新权限。日志通常会说明原因。"],
  },
  haproxy: {
    en: ["The entry does not pass connections on", "People cannot connect through this server. The logs often say why."],
    ru: ["Вход не передаёт соединения дальше", "Через этот сервер подключиться нельзя. Причина часто видна в логах."],
    zh: ["入口没有转发连接", "用户无法通过此服务器连接。日志通常会说明原因。"],
  },
  web: {
    en: ["The web page of the server does not answer", "The logs often say why."],
    ru: ["Веб-страница сервера не отвечает", "Причина часто видна в логах."],
    zh: ["服务器的网页没有响应", "日志通常会说明原因。"],
  },
  delivery: {
    en: ["Subscriptions are not given out", "Apps keep the access they have and get no changes. The logs often say why."],
    ru: ["Подписки не раздаются", "Приложения работают с прежним доступом и не получают изменений. Причина часто видна в логах."],
    zh: ["订阅无法分发", "应用会保留现有权限，但收不到更改。日志通常会说明原因。"],
  },
  traffic: {
    en: ["The monthly traffic of the server is almost used up", "See who uses the most, or ask the provider for more."],
    ru: ["Месячный трафик сервера почти израсходован", "Посмотрите, кто расходует больше всех, или увеличьте лимит у провайдера."],
    zh: ["服务器的月流量即将用尽", "请查看谁用得最多，或向提供商增加流量。"],
  },
  backends: {
    en: ["Servers behind this entry do not work", "Look for the cause on the servers behind it."],
    ru: ["За этим входом не работают серверы", "Ищите причину на серверах за ним."],
    zh: ["此入口后面的服务器无法工作", "请在其后面的服务器上查找原因。"],
  },
  certificate: {
    en: ["The certificate ends soon or has ended", "It is not renewed by itself. Look for the cause."],
    ru: ["Сертификат скоро закончится или уже закончился", "Он не продлевается сам. Найдите причину."],
    zh: ["证书即将到期或已到期", "证书没有自动续期。请查找原因。"],
  },
  names: {
    en: ["The server has no way out to the internet, or finds no names", "Look for the cause, or ask the provider."],
    ru: ["У сервера нет выхода в интернет, или он не находит имена", "Найдите причину или спросите провайдера."],
    zh: ["服务器无法访问互联网或无法解析域名", "请查找原因，或询问提供商。"],
  },
  target: {
    en: ["The site behind REALITY does not answer", "New connections can fail. Check the site, and choose another one if it stays away."],
    ru: ["Сайт, которым прикрывается REALITY, не отвечает", "Новые подключения могут не работать. Проверьте сайт и выберите другой, если он не вернётся."],
    zh: ["REALITY 使用的网站没有响应", "新连接可能失败。请检查该网站，如果一直无响应，请另选一个。"],
  },
  clock: {
    en: ["The clock of the server is wrong", "Connections can fail because of it. Look for the cause."],
    ru: ["Часы сервера идут неверно", "Из-за этого подключения могут не работать. Найдите причину."],
    zh: ["服务器时钟不准确", "这可能导致连接失败。请查找原因。"],
  },
  other: {
    en: ["The server found a problem", "The details say more."],
    ru: ["Сервер нашёл проблему", "Подробности ниже."],
    zh: ["服务器发现了一个问题", "详情见下方。"],
  },
};
