// app.js — 轻伴 MVP 主控制器
// 串联 FileManager / SparkLLM / LLMService / ChatManager / DietRecorder

// ===== 版本号 =====
// 每次发布修改版本号，App 启动时显示在顶栏，点击可查看 CHANGELOG
const APP_VERSION = '3.43.0';
const APP_VERSION_DATE = '2026-12-08';
// 暴露版本到全局：启动诊断横幅据此判断新包是否真的加载到了最新代码
window.__qbVersion = APP_VERSION;

const HABIT_PROGRESS_STAGES = {
  scan: '扫描待处理的对话记录',
  read: '读取对话摘要',
  waiting: '等待模型回复',
  verify: '核验模型返回的原文依据',
  save: '保存习惯观察',
  saved: '已保存',
  deferred: '本日待重试',
};
const HABIT_PROGRESS_RETRIES = {
  format: '调整输出格式后补试',
  connection: '连接或服务异常后补试',
  outputLimit: '降低输出上限后补试',
};
// 晚间草稿预生成标记与候选摘要，正式日报在跨天后提交
const DRAFT_KEY = '.meta/daily-draft.json';
const THEME_UPGRADE_KEY = 'qingban-theme-upgrade-335';
const DAILY_ADVICE_SEEN_KEY = 'qingban-seen-daily-advice';
const SETTLEMENT_SEEN_KEY = 'qingban-seen-yesterday-settlement';

const CHANGELOG = [
  {
    ver: '3.43.0', date: '2026-12-08',
    items: ['更新聊天首页、欢迎卡和输入区的视觉样式，优化今日建议与昨日结算的可读性', '更多功能按日常、设置和数据与调试分组，记忆面板改用标签和习惯卡片']
  },
  {
    ver: '3.42.4', date: '2026-12-08',
    items: ['今日建议和昨日结算可标记为已看过，并从「更多功能」重新查看']
  },
  {
    ver: '3.42.3', date: '2026-12-08',
    items: [
      '打开聊天即可看到今日建议，离线先显示基础建议，联网后可更新为 AI 建议',
      '聊天页保留昨日结算状态与完成时间，晨间提醒可直达今日建议'
    ]
  },
  {
    ver: '3.42.2', date: '2026-12-07',
    items: ['宠物移到聊天快捷栏中间，打卡移到「更多功能」菜单']
  },
  {
    ver: '3.42.1', date: '2026-12-07',
    items: [
      '修复带自定义回答开关的追问显示为原始标签，选项可点选，旧记录显示为可读的问题和选项'
    ]
  },
  {
    ver: '3.42.0', date: '2026-12-07',
    items: [
      'Android 支持凌晨锁屏结算，自动按日期补跑并保存已完成步骤，离线先处理本地任务',
      '结算记录显示系统计划、实际启动时间、步骤与模型响应阶段，可复制近 7 天的调试摘要'
    ]
  },
  {
    ver: '3.41.10', date: '2026-12-07',
    items: [
      '修复习惯记忆显示内部数据，按类别展示习惯与状态，并可展开较长条目和对话依据'
    ]
  },
  {
    ver: '3.41.9', date: '2026-12-07',
    items: [
      '习惯刷新可选推理强度，自动适配供应商，也可为自定义接口手动指定参数格式',
      '供应商拒绝推理参数时用默认档补试，请求详情记录发送值和补试原因'
    ]
  },
  {
    ver: '3.41.8', date: '2026-12-07',
    items: [
      'DeepSeek 官方、火山方舟 V4.1 Flash 和 OpenCode Go 的 DeepSeek V4.1 Flash 习惯刷新使用较轻的推理档位'
    ]
  },
  {
    ver: '3.41.7', date: '2026-12-07',
    items: [
      '习惯刷新可查看请求详情，显示实际输入、流式正文和接口提供的推理片段',
      '记录发送、响应、核验和保存阶段，可回看本轮各次请求及超时位置'
    ]
  },
  {
    ver: '3.41.6', date: '2026-12-07',
    items: [
      '昨日结算实时显示习惯刷新处理的日期、当前阶段、已保存和待处理的天数',
      '等待模型时显示已等时间、剩余时间、输出上限和补试原因，手动复核也显示实时进度'
    ]
  },
  {
    ver: '3.41.5', date: '2026-12-07',
    items: [
      '习惯刷新默认请求 65,535 个输出 token，接口明确拒绝长度上限时改用较小额度',
      '习惯刷新每天默认等待 180 秒，手动复核默认等待 240 秒，可使用设置中更长的请求超时'
    ]
  },
  {
    ver: '3.41.4', date: '2026-12-07',
    items: [
      '习惯刷新给每个日期独立的等待时间，超时日期留待重试，其他日期仍可保存',
      '昨日结算可点「继续补齐」，沿用已保存进度，限流时暂停本轮',
      'Android 习惯请求使用原生连接和读取超时，DeepSeek 官方习惯请求使用非思考模式'
    ]
  },
  {
    ver: '3.41.3', date: '2026-12-07',
    items: [
      '后台习惯刷新按天请求模型，只带少量相关旧习惯，每天核验后立即保存',
      '60 秒内只完成部分日期时保留已完成进度，下次从未处理日期继续，结算明细显示超时阶段'
    ]
  },
  {
    ver: '3.41.2', date: '2026-12-07',
    items: [
      '习惯刷新可读取带说明或代码块的结构化回复，并继续核对每条习惯的日期和原文',
      '模型回复为空、被截断或格式有误时，在原时间预算内补试一次；仍失败则保留本批记录'
    ]
  },
  {
    ver: '3.41.1', date: '2026-12-07',
    items: [
      '习惯刷新遇到模型连接中断时补试一次，后台刷新总预算仍为 60 秒，失败保留待处理记录',
      '昨日结算按步骤恢复进度，合并旧记录中重复的快照和 AI 周报',
      '宠物行李正确显示 AI 生成的食物，取出后放回背包；资料缺失的旧物品也可取出并保留数量'
    ]
  },
  {
    ver: '3.41.0', date: '2026-12-07',
    items: [
      '后台分批分析新增对话摘要，习惯刷新最多等待 60 秒，超时保留进度供后续结算继续',
      '旧习惯保留来源和变更历史，近期未观察到的习惯减少主动引用，新增证据可恢复',
      '聊天可确认、更改、停止或撤回习惯，手动复核保留近 21 天范围，结算明细正确显示各步骤状态'
    ]
  },
  {
    ver: '3.40.1', date: '2026-12-04',
    items: [
      '模型把追问和选项写进回复正文时，轻伴可以显示为可点选的追问卡片，答完继续对话'
    ]
  },
  {
    ver: '3.40.0', date: '2026-12-04',
    items: [
      '自动热量目标按档案目标体重和日期、近期运动、体重趋势及饮食记录估算缺口',
      '自动缺口按周复核，已有手动设置优先，饮食卡和健康页可查看估算依据'
    ]
  },
  {
    ver: '3.39.1', date: '2026-12-04',
    items: [
      '体脂报告未识别出测量日期时默认填今天，可在确认前修改',
      '确认体脂报告后继续生成 AI 解读，重试沿用已保存的数据'
    ]
  },
  {
    ver: '3.39.0', date: '2026-12-04',
    items: [
      '体脂报告和蓝牙称重共用带版本的身体指标记录，保留单位、来源和可用读数',
      '详细趋势可查看每次称重的指标，聊天与周报可查询历史，并按设备和算法判断可比性'
    ]
  },
  {
    ver: '3.38.0', date: '2026-12-04',
    items: [
      '聊天可确认体脂报告截图，保留精确体重、基础代谢与来源，并合并匹配的蓝牙称重',
      '可开启自动热量目标，使用体脂报告或档案估算，结合日常活动与计划缺口定期复核',
      '聊天、健康动态和周报共享按记账日生效的热量目标，饮食卡可查看计算依据'
    ]
  },
  {
    ver: '3.37.1', date: '2026-12-04',
    items: [
      '聊天饮食进度支持热量目标区间，并使用记录当天生效的目标',
      '聊天饮食进度展示当天营养构成，缺少目标时收起空圆环和占位数据'
    ]
  },
  {
    ver: '3.37.0', date: '2026-12-03',
    items: [
      '健康动态新增五类主动分析，覆盖体重走势、营养总览、营养单项变化、体脂变化和每周食物种类',
      '饮食分析使用记录日期当时的营养目标，膳食纤维标明原始记录、数据库或 AI 估算来源',
      '体脂秤保留按设备和算法区分的测量历史，图表可查看实际记录并带着依据询问轻伴'
    ]
  },
  {
    ver: '3.36.1', date: '2026-12-03',
    items: [
      '健康动态自动分析近 7 天食物种类、常吃食物和两期记录的变化',
      '每日饮食明细可从健康页展开，减少动态中的重复热量卡片'
    ]
  },
  {
    ver: '3.36.0', date: '2026-12-03',
    items: [
      '新增全屏健康动态，自动选图展示近 30 天体重、饮食和训练，保留详细趋势和周报',
      '动态卡支持查看数据依据，并可带着对应记录回到聊天请轻伴解读',
      '统一饮食统计读取口径，按各项营养素的实际记录天数计算周均'
    ]
  },
  {
    ver: '3.35.2', date: '2026-12-03',
    items: [
      '饮食记录保存后在聊天中显示热量进度环，展示已记录摄入、目标差额和估算运动消耗',
      '饮食进度卡随对话保留记录时的数值'
    ]
  },
  {
    ver: '3.35.1', date: '2026-12-03',
    items: [
      '聊天餐食明细改用营养卡片展示热量、营养素和可展开的食物清单，普通宽表格支持横向滑动',
      '更新运动、打卡、趋势、拍餐、发送和记忆入口的图标造型'
    ]
  },
  {
    ver: '3.35.0', date: '2026-12-03',
    items: [
      '全 App 采用清新轻暖配色和统一的卡片、图标与弹层样式，聊天首页新增小芽欢迎卡和日常记录入口',
      '运动页优先展示进行中的训练和近 7 天统计，常用时长可展开，修复窄屏和大字号下计时按钮换行',
      '加入操作与保存反馈动效，识别和追问状态在聊天内呈现，适配系统减少动效设置'
    ]
  },
  {
    ver: '3.34.1', date: '2026-12-03',
    items: [
      '移除聊天页宠物悬浮球和对应开关，顶栏宠物入口继续可用'
    ]
  },
  {
    ver: '3.34.0', date: '2026-12-03',
    items: [
      '新增力量训练逐组记录，支持动作库、自定义动作、草稿续记和训练后补录',
      '运动历史支持筛选、编辑和删除，新增同动作进步对比及按运动类型汇总距离和配速',
      '运动日志保留动作和组次，轻伴可按当前话题回忆相关训练'
    ]
  },
  {
    ver: '3.33.2', date: '2026-12-03',
    items: [
      '修复追问等待超过 180 秒误报超时：等待用户作答期间暂停请求看门狗，回答后由下一次模型请求重新计时'
    ]
  },
  {
    ver: '3.33.1', date: '2026-12-03',
    items: [
      '修复流式追问遮挡前文：问题与选项在聊天内显示，作答后保留选择并接续回复，自定义输入由用户点按打开'
    ]
  },
  {
    ver: '3.33.0', date: '2026-12-03',
    items: [
      '新增按当前情景主动回忆旧经历，支持饮食复盘、作息与目标变化、里程碑和相关训练',
      '每日精选有用户证据的重要经历，合并重复内容，保留原始存档与可核对的来源',
      '查看上下文标记主动回忆的来源，区分真实经历、转述和建议'
    ]
  },
  {
    ver: '3.32.0', date: '2026-12-03',
    items: [
      '修复每日摘要调用，复用有效晚间草稿，超时保存对话全文，跨天重试防重复写入',
      '新增明确饮食偏好整理，保留来源日期，近期推测作为参考，旧记录可继续查询',
      '改善按记账日查询饮食、运动、周报与对话，限制自动历史材料和只读工具结果的大小',
      '「查看上下文」展示实际请求的召回来源、工具和逐轮输入量'
    ]
  },
  {
    ver: '3.31.0', date: '2026-12-03',
    items: [
      '新增：健身动作库 — 内置 free-exercise-db 876 个动作（公共领域），AI 新增 exercise_guide 工具：给运动建议/答"XX怎么做"前先查库（器械/目标肌肉/难度/分步要领），不再凭记忆编动作；检索支持中文别名（深蹲/卧推/哑铃等 70+ 词）',
      '新增：聊天动作卡片 — AI 推荐动作处插入 [[exercise:id]] 渲染卡片：双帧轮播动画演示（1746 帧本地 WebP 约 18MB，覆盖 873 动作）+ 器械/肌肉/难度中文标签 + 英文原文步骤折叠；人设 v27，动作库新增 21 项单测全量 440 过'
    ]
  },
  {
    ver: '3.30.3', date: '2026-11-25',
    items: [
      '修复：修为低于本境下限导致进度条空/小境界异常 — 载入时强制校准修为至当前境界下限并记 🛠 日志（v3.28.0 门槛上调的旧档未迁移、连次心魔爆发均可跌破下限；如金丹境修为 400 自动校准为 700），state.version 升 2',
      '修复：连续活跃只认习惯打卡 — 改为任意修行行为都计数（打卡/三餐/运动/称重/洞府探索/渡劫），断签判定同步改为按最后活跃日（与习惯打卡解耦），引导文案与人设 v26 同步，全量 419 测试过'
    ]
  },
  {
    ver: '3.30.2', date: '2026-11-25',
    items: [
      '修复：修仙面板生平卡「展开全文」不完整 — 展开状态从 DOM 改为实例标志（面板任何重渲染不再打回折叠态），全文随面板体滚动呈现（去掉 60vh 内滚动框），打开面板时重置为折叠，全量 410 测试过'
    ]
  },
  {
    ver: '3.30.1', date: '2026-11-25',
    items: [
      '修复：心境裁定步骤 90s 超时失败 — LLM 产出与数值套用解耦（套用收口在结算步骤内，超时后旧调用仍在后台跑也不重复套用），超时放宽至 150s 且失败 10s 后自动重试一次（对齐习惯刷新/宠物心声模式，结算链末端 LLM 密集易撞限流），全量 410 测试过'
    ]
  },
  {
    ver: '3.30.0', date: '2026-11-24',
    items: [
      '新增：心境裁定 — 每日结算 LLM 读昨日聊天摘要裁定心境事件（守律/欲念/压力/顺遂/感悟五类，数值由系统定），道心/心魔/修为随之微调；AI 对话新增 cultivation_mood 工具可即时裁定（每日额度封顶），聊天内容真正影响修仙',
      '升级：本世生平档案改为 LLM 小说连载 — 以修行事件为主线、用户日常为灵感种子尽情虚构剧情（埋伏笔/结因果/造人物），档案上限 4000→6000 字，面板生平卡点击展开全文',
      '升级：机缘/洞府剧情 LLM 自由创作精彩际遇，可呼应近日生活意象（数值仍由掷签档位钳制）；转世家世改为小说主角式强戏剧开局',
      '升级：AI 对话注入「近日修行纪事」，聊天自然衔接昨日渡劫/机缘/心境剧情；人设 v25，全量 410 测试过'
    ]
  },
  {
    ver: '3.29.1', date: '2026-11-24',
    items: [
      '调整：顶栏只留记忆/趋势/打卡，运动/宠物/修仙移到输入框上方快捷栏（与原蓝牙称重同行）；蓝牙称重快捷按钮移除（称重在功能菜单「蓝牙体脂秤」进）；浏览器环境不再整栏隐藏快捷栏，全量 399 测试过'
    ]
  },
  {
    ver: '3.29.0', date: '2026-11-24',
    items: [
      '新增：小境界（初期/中期/后期/大圆满）— 每个大境界内按进度分 4 段，长门槛内进度更平缓；跨段记「🌊 境界精进」日志并进入生平档案；面板/摘要/AI 状态均展示（如「金丹·中期」），全量 399 测试过'
    ]
  },
  {
    ver: '3.28.0', date: '2026-11-24',
    items: [
      '重调进阶节奏：境界门槛 30→240 起跳（炼气→筑基约 2-3 天，一路到金仙约一年以上），坊市同步重调（养气丹 30/筑基丹 60 → 金仙丹 5000 灵石），不再一日金丹',
      '洞府/机缘改「天道掷签」：吉凶档由本地随机定（大吉 20%/吉 30%/平 25%/凶 25%，机缘另含 15% 无波澜），LLM 在档内编剧情与具体数值（prompt 要求小说片段感：人物/地点/转折），sanitize 按档钳制——不再全是「平」',
      '新增本世生平档案：每一世一份 cultivation/life-N.md（家世/修行纪事/人物因果/心境感悟），每日结算 LLM 续写完善（步骤 3.11 可开关）；身死时落笔「卒于」，转世时 AI 读前世概要安排今生家世（因果相续）；面板展示生平卡，AI 对话注入生平片段可引用剧情',
      '人设升级 v24：AI 可自然引用生平中的人物与因果互动（"道友前世与那散修的因果…"），让每一世的故事在对话中活着',
      '测试：cultivation-manager 达 80 项（掷签分布/档内钳制/生平文档创建与卒于落笔），全量 395 过'
    ]
  },
  {
    ver: '3.27.1', date: '2026-11-23',
    items: [
      '修复：修仙坊市丹药点不动 — 物品网格渲染 data-cult-shop，事件委托却监听 [data-cult-buy]，选择器不匹配导致点击无响应；委托改为 [data-cult-shop]（储物袋 data-cult-inv 不受影响），全量 386 测试过'
    ]
  },
  {
    ver: '3.27.0', date: '2026-11-23',
    items: [
      '新增：修仙系统（与宠物系统并行解耦，宠物即灵宠）— 用户本人修真：打卡=吐纳、运动=打坐炼体、三餐=服灵膳、称重=内视探脉，自动发放修为；选灵根（金/木/水/火/土，亲和行为修为+25%）+取道号开局，资质加权随机（凡/灵/地/天品）',
      '新增：境界与渡劫 — 十境界（炼气→金仙），修为不自动突破：需服对应突破丹渡劫（坊市 20→330 灵石，成功率随境界 85%→35% 递减，天品+5%/伤势-15%/道心低迷-10%），失败重伤 3 天+修为跌落；机缘/洞府小概率顿悟灌顶直接突破',
      '新增：身死道消与转世重修 — 渡劫失败中 15% 身死：转世继承灵根资质、灵石留 10%、每世悟性+5%，LLM 生成家世背景+小 perk（灵石/速度/洞府/机缘四选一白名单）',
      '新增：道心/心魔与习惯联动 — 打卡+道心、全达标+5/-8；破戒+5、连续 2 天未达标+10/天、断签道心-5；道心≥80 速度+10%、<30 速度-20%+渡劫-10%；心魔≥100 爆发（修为-10%、收益减半），土灵根心魔滋生-20%',
      '新增：机缘与洞府（LLM 天道裁定）— 打卡后 25% 触发机缘（日限 2 次）、面板/AI 探索洞府（日限 3 次）：prompt 注入道心/心魔+近 2 天习惯遵守摘要裁定吉凶，结构化 JSON 经 sanitize 收敛（防数值爆炸），失败均降级模板',
      '新增：修仙面板（顶栏☯入口）+ cultivation_status/cultivation_explore 工具 + 系统提示「修行状态」注入段 + 人设 v23（道友相称/天道裁定/不催促渡劫）；结算新增步骤 3.10「修仙状态结算」与机缘开关；坊市 12 件（突破丹/养气/清心/疗伤丹）',
      '测试：新增 cultivation-manager 71 项单测（境界/速度公式/道心/心魔/渡劫概率/转世/坊市/机缘洞府收敛/日志摘要），全量 386 过'
    ]
  },
  {
    ver: '3.26.0', date: '2026-11-21',
    items: [
      '新增：宠物道具动态化（日常生成 + LLM 创作）— 新增动态物品池 .meta/pet-items.json，物品使用/购买/装行李/背包全部兼容静态+动态双来源',
      '新增：每日特供 — 跨天结算 LLM 结合近两天对话、季节与性格生成 1-2 个当日限定道具（如聊了加班→"加班回血咖啡"），上架商店「今日特供」区（轻币购买、上架 3 天后下架），结算新增「宠物每日特供」开关',
      '新增：AI 现场制作 pet_craft 工具 — 对话中说"帮小冰做个便当"，AI 参数即作品（结合对话上下文命名与设计效果），系统收敛数值后入包（5 轻币材料费、每日 2 次防刷）；旅行回家特产改由 LLM 按目的地现编（失败降级静态随机），人设升级 v22',
      '安全收敛：LLM 生成物品统一 sanitize（kind 白名单 food/toy/care 不开放 heal、效果按 kind clamp、价格 3-20、文本限长），防止数值爆炸',
      '测试：pet-manager 新增 13 项（sanitize 收敛/craft 限次与费用/动态物品购买使用装行李/特供解析），全量 315 过'
    ]
  },
  {
    ver: '3.25.0', date: '2026-11-20',
    items: [
      '新增：宠物个性化一期（LLM 深度集成）— ① 性格档案 rules/pet-personality.md：跨天结算由 LLM 从对话与宠物动态中归纳主人特点，持续合并更新（固定注入系统提示词，每只宠物独一无二）；② 今日心声：结算 LLM 基于性格档案+昨日事件+主人打卡表现生成第一人称心声（60-100 字），落盘 pet/日期.md「今日心声」段并在面板展示心声卡，失败静默跳过宁缺毋滥（结算新增「宠物心声与性格」开关）',
      '新增：跟宠物说话 — 用户说"想跟球球说说话"时 AI 用宠物第一人称简短回应（结合性格档案与共同经历：旅行/明信片/心声），宠物不回答健康专业问题；人设升级 v21',
      '新增：奖励播报 — pet_status 返回今日已获奖励清单（rewardsToday），AI 记录完饮食/运动可顺带播报"球球刚获得 2 轻币和 1 个苹果哦"（一天至多 1-2 次）',
      '新增：周报宠物段 — 周报数据新增「宠物本周」段（出行/明信片/升级/生病统计 + 当前等级），AI 周报可自然带过宠物一周动态',
      '修复：非流式 LLM 调用（习惯学习/宠物心声/明信片等）在浏览器开发模式下全部 404 的存量问题 — ① SparkLLM 请求地址策略：baseURL 为空走本地代理 /api/chat（此前拼成 /chat/completions 落到静态 404），仅域名的 baseURL 补 OpenAI 约定 /v1 前缀；② 无用户 Key 时一律走本地代理（此前用户只填 apiBaseURL 不填 Key 会直连该地址因无鉴权 401，普通聊天走流式代理正常而被长期掩盖）',
      '测试：pet-manager 新增 9 项（rewardsToday 聚合跨日重置/parseVoiceReply 容错/saveDiary 落盘/周报统计），全量 302 过'
    ]
  },
  {
    ver: '3.24.0', date: '2026-11-20',
    items: [
      '新增：宠物旅行系统（旅行青蛙式）— Lv.5「轻盈」解锁；收拾行李（只能装食物，1 件约 1-2 天、2 件以上 2-3 天）→ 下次跨天结算自动出发（目的地从公园/海边/山顶/古镇/温泉等 10 处随机）→ 旅行中暂停饥饿/清洁衰减与生病判定（心情每日 +5）→ 归期随机回家',
      '新增：AI 明信片 — 旅行中每日按概率寄回明信片（跨天结算时 LLM 结合目的地/旅行天数/用户打卡情况生成第一人称文案，失败重试 1 次后降级模板），落盘 .meta/pet-postcards.json 滚动保留 30 张，收到时推送「📮 XX 寄来一张明信片」，面板新增明信片区',
      '新增：回家结算与行为挂钩 — 随机带回 1-2 件旅行限定特产（🍡三色团子/🍵高山茶/🎐风铃/🪨纪念石，商店不售），基础 +30 成长/+10 币；旅行期间每日习惯全达标则每天额外 +15 成长/+3 币；出发/回家均推送通知',
      '新增：pet_travel 工具（AI 可查旅行状态/代装行李/取出），人设升级 v20 旅行段；面板旅行区（解锁引导/打包视图/旅行状态横幅）、旅行中互动按钮禁用；v3.23 老存档自动补齐 travel 字段免迁移',
      '测试：pet-manager 新增 15 项旅行单测（纯函数确定化/解锁门槛/装包取出/出发/旅行中免衰减免生病/归期回家/行为加成/明信片滚动），全量 293 过'
    ]
  },
  {
    ver: '3.23.0', date: '2026-11-19',
    items: [
      '新增：宠物系统（对标 QQ 宠物）— 首次打开宠物面板可领养小鸡/企鹅/仓鼠/小猫并命名；四维状态（饱食/清洁/心情/健康）+ 成长等级（破壳→传说 10 级）；打卡/记三餐/运动/称重自动奖励轻币与宠粮掉落并涨成长值；饥饿/清洁/心情随跨天衰减，需手动喂食/清洁/玩耍；连续低水位 2 天会生病、连续生病 7 天不管会离家出走（不死，可接回家）；轻币商店售食物/玩具/清洁用品/感冒药',
      '新增：宠物面板（顶栏新入口）+ 聊天区右下角常驻悬浮球 — 悬浮球表情随物种、状态环颜色随最差状态值变化，点击打开面板；面板含形象舞台动画/四维状态条/背包使用/轻币商店/成长日志，可一键隐藏悬浮球',
      '新增：AI 深度集成 — 宠物状态每轮注入系统提示词动态段（不影响 KV 缓存前缀）；新增 pet_status / pet_care 工具（AI 可代喂食/清洁/玩耍/治病）；AI 人设升级 v19：可自然聊宠物但保持克制不催促，设备端启动自动升级',
      '新增：跨天结算新增「宠物状态结算」步骤（衰减/生病判定，可在结算设置中开关）；生病/出走即时推送通知；宠物成长日志自动落盘 pet/日期.md（系统生成，AI 只读）',
      '测试：新增 pet-manager 28 项单测（创建/四类行为奖励去重/升级边界/衰减幂等/生病出走时序/商店与物品拒绝路径/日志摘要），全量 278 过'
    ]
  },
  {
    ver: '3.22.3', date: '2026-11-18',
    items: [
      '修复：打卡热力图整卡空白无法排查 — 零打卡格从与卡片同底色（--bg3）改为可区分的浅色（--bg2），空数据也能看到网格轮廓；图注新增近 28 天累计打卡次数（无记录时提示「暂无打卡记录」）；打卡数据读取/解析失败时面板显式报错（旧版静默吞异常渲染空白，无法区分「没打卡」和「数据坏了」）；AI 若误将 habit-checkins.json 写成对象映射自动拍平容错聚合'
    ]
  },
  {
    ver: '3.22.2', date: '2026-11-17',
    items: [
      '修复：拍照记饮食仍只报总热量 — 两层根因双层修复：① 人设升级 v18：新增"食物照片回复必须逐样列出（名称+分量+单项kcal+蛋白/碳水/脂肪），拿不准标注（推测），不允许只报总热量"硬规则（此前只约束 diet 文件格式，聊天回复被主模型自由压缩成总热量账本）；② 识别指令改结构化逐行格式「名称｜分量｜~kcal｜蛋白/碳水/脂肪」一行一样、宁多勿漏，并明确"不要因不确定而只给总数"；设备端 CLAUDE.md 启动时自动升级到 v18，无需重装重置'
    ]
  },
  {
    ver: '3.22.1', date: '2026-11-17',
    items: [
      '优化：拍照记录饮食逐菜分解 — 此前视觉预识别指令只要求"估算总热量"，主对话看不到原图、只能转述一个总数；现识别指令要求逐样输出每个菜品/食物的名称、估算分量、单项热量（kcal）与蛋白质/碳水/脂肪估算（g），末尾汇总总热量与三大营养素合计，拿不准的菜品标注（推测）；逐菜营养顺既有 diet/日期.md 记录格式（每条含估算营养）直接落盘，体重秤/运动等其他图片识别行为不变'
    ]
  },
  {
    ver: '3.22.0', date: '2026-11-17',
    items: [
      '新增：运动板块 — 顶栏新增「🏃 运动」入口：秒表计时卡（时间戳实时计算，跨面板关闭/重启无漂移，结束后弹出保存条可改时长/距离/强度/备注）+ 常用运动一键快捷记录（首启内置饭后快走/篮球/健身房，可自定义）+ 近 7 天按日历史与周统计',
      '新增：GPS 自动测距 — 户外类型（快走/跑步/骑行/爬山）计时自动累计距离（APK 走 @capacitor/geolocation 新增定位权限，浏览器走 navigator.geolocation），Haversine + 三重过滤（精度>30m/抖动<5m/超速漂移），结束后可手改；篮球/健身房不测距。熄屏后系统停 GPS 为已知限制，提示亮屏使用',
      '新增：消耗估算精度升级 — 有实测距离时按「速度→MET 查表」（配速 5.2km/h 快走≈4.3 MET、跑步 8km/h≈8.3 MET），无距离回退强度档（低/中/高三档）；kcal=MET×体重×时长，体重快照取趋势最新数据；估算依据（MET/按配速/按强度）全链路透传展示',
      '新增：AI 运动工具 — record_exercise（对话说"打了一小时篮球"自动记录，带距离时按配速估算，自动写 exercise/日期.md 运动日志）+ get_exercise_status（查询当日/近 7 天运动汇总）；AI 人设 v17：运动只调 record_exercise，同名习惯打卡系统自动联动不重复调用',
      '新增：习惯自动联动 — 记录运动时按名称/类型关键词匹配同名习惯自动打卡（如"饭后快走"联动快走习惯计入 streak），toast 提示联动结果；运动数据进趋势面板（🏃 运动消耗近 7 天柱状图）与 AI 周报（运动明细段）',
      '测试：新增 exercise-manager.test.js（类型匹配/配速 MET 档位/消耗估算/MD 生成/周汇总/预设种子与软删 24 项）+ exercise-tracker.test.js（Haversine/抖动与超速过滤/秒表流程/状态持久化 17 项），全量 247 项通过'
    ]
  },
  {
    ver: '3.21.0', date: '2026-11-17',
    items: [
      '新增：激励系统 — 打卡提醒文案智能化（告别千篇一律）：全达标→正面文案「✓ 连续 X 天，明天见」；晚间 20:00 未达标且 streak≥3→损失框架「连续 X 天要断了」；中午温和不施压；周末换轻松语气；文案按日期轮换避免通知疲劳。打卡/撤销后当日重注册提醒，晚间文案随真实进度实时切换',
      '新增：补卡券（每周 1 张）— 昨天漏打卡的习惯可在打卡面板用券补回，写入真实日期记录、streak 自动接上；面板显示「昨日未达标习惯 + 剩余张数」，周切换自动重置',
      '新增：打卡即时反馈 — 打卡/补卡成功弹 toast 显示当前 streak；streak 达 7/21/50/100 天触发里程碑庆祝；打卡面板汇总行新增「近 7 天完成率」（数据此前已计算但从未展示）',
      '新增：周报推送 — 周日结算生成 AI 周报后，自动预约周一早 8:30 系统通知引导打开（fresh-start 效应），点击直达趋势页；周五早安问候附带「🌈 周末轻计划」，周末语气放松、建议强度减半',
      '优化：AI 人设升级 v16 — 新增「记录不审判」条款：外出就餐/周末聚餐/偶尔吃多时不评价热量、不说教、禁用"罪恶/失控/放纵"类词汇，肯定记录行为本身（记下来就是赢）',
      '修复：npm test 在 Node 24+ 失效 — Node 24 不再把目录当作 --test 参数，改为 glob 模式 "test/*.test.js"',
      '测试：新增 habit-manager.test.js（streak/补卡券/里程碑/ISO 周号 12 项，该模块此前零单测）+ 通知文案模板 5 项，全量 206 项通过'
    ]
  },
  {
    ver: '3.20.3', date: '2026-10-26',
    items: [
      '优化：发图识别现在会带上用户随图发送的文字 — 此前视觉预识别只看图（识别指令+食物清单+今日对话），用户在文字里点明的关注点（如"看配料表"）视觉模型并不知道；现作为【用户附言】置于识别上下文首位（组装逻辑抽为 SparkLLM.buildRecognitionContext 纯函数，附 3 项单测，全量 190 过），主对话阶段行为不变'
    ]
  },
  {
    ver: '3.20.2', date: '2026-10-26',
    items: [
      '优化：搜秤成功率与速度 — ① 连接成功后记住这台秤（.meta/scale-device.json），下次点「蓝牙称重」直连优先（8s 超时自动转扫描），秤醒着时秒连；② 广播匹配新增厂商数据 0x27AC/0xAC 指纹（秤处于隐私模式不带名也能识别）；③ 扫描窗 30s→45s 并带倒计时提示（含"踩秤唤醒/关闭官方 App"提醒）；④ 未找到秤的报错按场景给出排查建议；近距离无名广播的厂商数据原文进日志便于识别'
    ]
  },
  {
    ver: '3.20.1', date: '2026-10-26',
    items: [
      '修复：顶栏与系统状态栏重叠 — Android 15+ 对 targetSdk 35+ 强制边到边（Capacitor 8 模板 targetSdk 36），App 顶栏画进状态栏与时钟/状态图标叠在一起；MainActivity 在原生层把「系统栏+刘海」顶部 inset 作为 WebView 顶边距，Web 内容始终从状态栏下方开始，老系统 inset 为 0 行为不变'
    ]
  },
  {
    ver: '3.20.0', date: '2026-10-26',
    items: [
      '新增：支持蚂蚁阿福 A1 款体脂秤（AFU-WL-TZ-A1，沃莱标准协议）— 真机日志确认 A1 与 B1 协议完全不同（FFB0/FFB1/FFB2 + 0xAC 帧），现按 GATT 树自动识别双协议；A1 流程：连接触发 FFB2 通知 → 写用户资料 → 0xD5 实时体重（锁定位）→ 0xD6 阻抗帧完成；体成分按 Segal(1988) BIA 公式本地估算（无有效阻抗时 Deurenberg 兜底，体重稳定 15s 无阻抗按仅体重收尾）；广播中解析 deviceType（0x27AC 数据），新增 9 项协议单测，全量 186 项通过'
    ]
  },
  {
    ver: '3.19.1', date: '2026-10-26',
    items: [
      '修复：真机扫描收不到任何蓝牙广播（调试日志显示 20s 回调 0 次）— 此前按 service 0xfc50 做硬件过滤，秤广播包不带该 service UUID 时结果被整体滤掉；改为全量扫描（LOW_LATENCY）+ 回调内按「名字含 AFU」匹配（openScale 判定法）+ serviceData 带 fc50 无名设备兜底；窗口 20s→30s；候选广播全留痕，超时报错区分「0 广播（查系统定位开关/重启蓝牙）」与「有广播名字不匹配（列设备名）」；新增定位服务状态诊断日志'
    ]
  },
  {
    ver: '3.19.0', date: '2026-10-25',
    items: [
      '新增：PWA 网页版适配（iOS 分享用）— 补全 manifest/图标/Apple 触屏图标，Safari「添加到主屏幕」即独立窗口全屏运行；刘海屏安全区适配与输入框 16px 防 iOS 聚焦缩放（仅浏览器环境生效，APK 不变）；Service Worker 网络优先离线兜底（仅浏览器注册）；iOS/微信首次访问显示安装引导条；非原生环境隐藏蓝牙体脂秤全部入口；「Kimi K3 全量配置」预设环境自适应 — APK 走 Coding Plan 默认，网页版直连 Kimi 开放平台（api.moonshot.cn，实测浏览器可 CORS 直连，Coding Plan 地址浏览器不通）'
    ]
  },
  {
    ver: '3.18.3', date: '2026-10-25',
    items: [
      '优化：聊天输入框上方新增「蓝牙称重」快捷按钮 — 一点即开弹窗并自动开始搜秤（免二次点击），直接进入体脂秤搜索阶段；称重进行中再点只切回现场不重置状态；浏览器网页版点击仍给出"请用 APK"提示'
    ]
  },
  {
    ver: '3.18.2', date: '2026-10-25',
    items: [
      '修复：点击「蓝牙体脂秤」菜单无反应 — 弹窗层 .file-viewer 的 CSS 默认 display:none，打开时只清了内联样式没写 flex，导致弹窗实际已创建但不可见；现与模型设置弹窗同款以内联 flex 覆盖，浏览器实测弹窗正常弹出'
    ]
  },
  {
    ver: '3.18.1', date: '2026-10-25',
    items: [
      '增强：蓝牙体脂秤全链路调试日志 — 三路输出（console / 内存环形缓冲 / .meta/scale-log.md 持久化，记忆面板可查看），覆盖扫描候选广播、GATT 树快照、每一帧收发 hex 与解析拒因、状态机每步翻转、失败现场快照（标志位+计数+最近帧）；弹窗新增「复制调试日志」按钮一键带走，异常收敛不再靠猜'
    ]
  },
  {
    ver: '3.18.0', date: '2026-10-25',
    items: [
      '新增：蓝牙体脂秤直连（蚂蚁阿福 AFU-BH-TZ-B1 · 沃莱）— 菜单新增「蓝牙体脂秤」，蓝牙直读体重+阻抗，体脂率/骨骼肌/水分/骨量/内脏脂肪按官方公式本地计算，写入 BODY_METRICS.md 后自动触发 AI 读取分析，秤内历史一并补入趋势表；29 个协议单测与 openScale 抓包帧逐字节对齐；浏览器网页版不支持蓝牙（仅 APK 可用）'
    ]
  },
  {
    ver: '3.17.0', date: '2026-10-24',
    items: [
      '优化：界面现代化清新化 — 文件查看器支持 Markdown 渲染（标题/表格/列表/引用/代码块/front-matter 日期徽标，此前为纯文本铺陈）；趋势图打磨（体重图渐变面积、热量图中位网格参照线、宏量图图例圆点化+柱顶圆角）；全局质感升级（药丸按钮微动效、卡片描边+柔和阴影、弹层毛玻璃、细滚动条、聊天气泡柔和化）'
    ]
  },
  {
    ver: '3.16.3', date: '2026-10-24',
    items: [
      '修复：打卡热力图格子挤在左上角显示不全 — v3.6.0 起格子仅 11px、只占画布宽度 30%（右侧大片空白），现按画布宽度反推格子尺寸并居中铺满，视觉与体重/热量图对齐'
    ]
  },
  {
    ver: '3.16.2', date: '2026-10-24',
    items: [
      '修复：趋势面板「三大营养素」日均被全零数据天摊薄 — 初始化写入的 0/0/0 天不画柱子却计入日均分母，导致日均与柱子标注对不上（如柱 326g 而日均合计仅 164g）；现与画柱口径一致，全零天不参与平均'
    ]
  },
  {
    ver: '3.16.1', date: '2026-10-24',
    items: [
      '安全：移除内置 Kimi API Key（原 Key 已在官方后台吊销失效）— 代码与 APK 不再携带任何密钥，API Key 改为在「设置 → 连接配置」中填写、仅存本机；浏览器开发模式不受影响（仍走本地代理）'
    ]
  },
  {
    ver: '3.16.0', date: '2026-10-24',
    items: [
      '优化：图片预识别携带辅助上下文 — 识别阶段注入用户食物种类清单（rules/food-types.md，前 1500 字）与当日对话记录（至多 2000 字），视觉模型可结合用户常吃食物与当天聊天内容更准地识别（家常菜名、上午提过的餐食不再凭空猜）；上下文构建失败自动降级为零上下文识别，不影响原流程'
    ]
  },
  {
    ver: '3.15.0', date: '2026-10-24',
    items: [
      '新增：营养分析全面加强 — 饮食记录从"仅热量"扩展为三大宏量营养素（每餐估算蛋白质/碳水/脂肪克数），当日汇总新增总营养素与「营养观察」（按食物组定性标记微量元素缺口，为补剂判断提供依据）',
      '新增：营养目标体系 — 蛋白质 1.2~1.6g/kg 等公式写入 BODY_METRICS.md「营养目标」节；对话中可问"营养分析/缺什么/要不要补剂"，AI 汇总近 7 天饮食给结论（食物优先、持续缺口才提补剂、遵医嘱）',
      '新增：record_metrics 工具支持宏量营养素双写（餐次与日总量），趋势面板新增「三大营养素（近 7 天）」堆叠柱状图（附蛋白质建议区间）',
      '新增：AI 周报新增「营养素与补剂」段 — 汇总近 7 天宏量日均与营养观察缺口，输出食物优先改善建议与补剂参考；昨日总结饮食线包含三大营养素概要',
      '优化：21 天 AutoDream 分析纳入日均蛋白质，持续偏低时给洞察提示'
    ]
  },
  {
    ver: '3.14.0', date: '2026-10-24',
    items: [
      '新增：食物种类记忆 — 新记忆文件 rules/food-types.md（主食/蛋白质/蔬菜/水果/饮品/零食加餐/外卖外食/其他分类），AI 记录饮食发现新食物自动归类追加（清单已固定注入系统提示词，无需额外读取），推荐食物优先选用户熟悉的、种类单一时温和建议多样化',
      '新增：食物种类结算兜底 — 跨天结算数据完整性检查新增第 6 项（对话中出现的新食物 vs food-types.md），遗漏时自动补写',
      '新增：记忆面板新增「食物种类」分组；food-types.md 纳入每日记忆快照（误删可回滚）'
    ]
  },
  {
    ver: '3.13.4', date: '2026-10-13',
    items: [
      '优化：设置页连接配置增加填写提示 — BASE URL 标注"不要带末尾 /chat/completions，程序会自动拼接"，模型选择组标注"需与 API 服务端模型名一致"，避免误填导致 404'
    ]
  },
  {
    ver: '3.13.3', date: '2026-10-11',
    items: [
      '修复：工具调用轮次耗尽时不再丢弃已生成内容 — chat/chatStream 兜底返回保留 finalContent 并附准确提示，文案从误导性的"处理超时"改为"已处理 N 轮工具调用但未完成"；加诊断日志记录工具调用链便于排查 AI 循环'
    ]
  },
  {
    ver: '3.13.2', date: '2026-10-10',
    items: [
      '优化：移除聊天输入框底部快捷 chip（喝水/记体重/加餐）— 精简界面，相关 HTML/CSS/JS 一并清理'
    ]
  },
  {
    ver: '3.13.1', date: '2026-10-09',
    items: [
      '新增：模型设置新增「连接配置」分组 — 可配置 API 协议格式（openai/anthropic）、请求地址 BASE URL、API Key、请求超时、重试次数、自定义请求头、上下文窗口大小，运行时切换不同大模型服务无需改代码或重新打包',
      '优化：SparkLLM 连接参数动态刷新 — 在设置 UI 修改后立即生效（每次请求前 _refreshConn），超时/重试/自定义请求头从 QINGBAN_SETTINGS 读取',
      '修复：保存设置时丢失 onDemandLoad/onDemandTokenBudget/settlement 等未在 UI 暴露的字段'
    ]
  },
  {
    ver: '3.13.0', date: '2026-10-09',
    items: [
      '新增：每日结算步骤可配置 — 菜单「结算设置」勾选需要执行的步骤（昨日摘要/数据检查/习惯刷新/打卡记录/周度总结/记忆快照/AI周报/重建索引/刷新提醒/AutoDream 共 10 项），未勾选的步骤在凌晨跨天结算时自动跳过',
      '优化：settings.js 深合并 settlement/reminders 子对象 — 旧用户存档缺新增开关时自动补默认值，不再出现 undefined'
    ]
  },
  {
    ver: '3.12.0', date: '2026-09-27',
    items: [
      '新增：昨日总结三层提前结算 — 晚间 22:00+ 静默预生成草稿、凌晨 04:05 后台对齐结算（失败 15 分钟自愈重试至 9:00）、早打开断点续跑；早上打开即可见完整问候',
      '新增：单一入口闸门（settlement-gate）— 后台重试与用户打开恢复互不冲突，杜绝双跑',
      '优化：21 天习惯分析降频 — 距上次刷新 ≥2 天且有新摘要才跑（明细中显示"无新数据，已跳过"）；重步骤超时 90s→150s + 失败自动重试 1 次；明细弹窗显示失败原因',
      '优化：结算状态条移入聊天区顶部并瘦身（高度约 28px），修复位置漂移；步骤文案转中性描述'
    ]
  },
  {
    ver: '3.11.1', date: '2026-09-26',
    items: [
      '修复：Android 安装包版本号长期不更新 — 系统安装界面/应用管理里的 versionName 自 v3.4.1 起停在旧版（版本号第五处 build.gradle 无人同步）',
      '新增：scripts/sync-android-version.mjs — package.json 自动同步 build.gradle 的 versionName/versionCode，npm run sync/verify 与 build-all.ps1 均已接入'
    ]
  },
  {
    ver: '3.11.0', date: '2026-09-26',
    items: [
      '优化：CLAUDE.md v11 → v12 无损压缩（6,242 → 3,495 字符，-44%）— 重复教学去重、示例减半、新增文件地图节引导模型主动查文件；饮食格式模板等红线一字未动',
      '优化：固定前缀纯静态化 — PROFILE/身体指标移出 KV 缓存前缀（7,602 → 4,095 字符，-46%），记体重不再失效整个缓存',
      '新增：npm run prompt:eval 行为评测集 — 10 用例真实 LLM 只比工具调用行为（含 2 个召回用例），压缩前后均全部通过',
      '清理：删除 data/CLAUDE.md 旧模板；时间判断块表格化'
    ]
  },
  {
    ver: '3.10.0', date: '2026-09-26',
    items: [
      '新增：跨天结算后台化 — 打开 APP 立即可聊天，昨日摘要/习惯总结/周报等在后台顺序执行，顶栏状态条实时显示进度（点击看明细）',
      '新增：结算断点续跑 — 结算中被杀 APP 后再次启动自动从快照恢复，昨日数据不丢',
      '优化：问候拆两段 — 先发简短问候立即可聊，结算完成后再发含昨日总结的完整问候（已开聊则只发轻提示）',
      '优化：结算完成后自动失效 KV 前缀缓存（learned-habits 等固定文件后台更新后，AI 立即感知新档案）'
    ]
  },
  {
    ver: '3.9.0', date: '2026-09-26',
    items: [
      '新增：图片两阶段发送 — 图片先单独预识别（极简提示词、不带系统提示词），识别文字并入消息后主对话纯文本处理；不再切换视觉模型、工具循环不重复编码图片、可命中响应缓存',
      '修复：每条请求双发最新用户消息 — 新增 getHistoryForRequest() 弹出末尾当前消息，历史版本每次请求都把最新消息发送两遍',
      '新增：识别阶段状态条「🔍 识别图片中」；识别失败自动回退原图直发（零回归）'
    ]
  },
  {
    ver: '3.8.0', date: '2026-09-21',
    items: [
      '新增：三套界面主题（按 design/ui-proposals.html 三方案落地，与原三主题并存，菜单循环切换）— 晨雾呼吸（清新渐变+大圆角气泡）、暗色玻璃（深空光晕+弹窗毛玻璃）、暖纸手账（纸纹底+衬线标题+纸片投影）',
      '主题细节：纯视觉层实现（CSS 变量 + 少量主题特化），不动 DOM 结构与业务逻辑；毛玻璃 backdrop-filter 渐进增强，不支持时半透明底仍可读；旧主题值异常自动回退默认'
    ]
  },
  {
    ver: '3.7.0', date: '2026-09-19',
    items: [
      '新增：通知系统升级 — 接入 Capacitor LocalNotifications 系统级调度（App 被杀后提醒仍可达），Web 环境自动降级原横幅路径，启动时与系统调度对账（reconcile）',
      '新增：主动陪伴 — 晨间问候（昨日体重/打卡回顾）、打卡提醒系统级定点两次、晚间复盘提醒，均为模板文案离线生成（零 LLM 调用）',
      '新增：提醒设置 — 菜单新入口，三个提醒的开关与时间可配置，首次开启请求通知权限；系统通知点击路由到对应面板',
      '新增：Auto Dream 自动触发 — shouldTrigger 接入跨天流程，本周无周报且数据足够时后台静默生成，防重+横幅提示',
      '新增：record_metrics 双写 — AI 写 diet/MD 后同步提交结构化热量/体重，趋势读数双写数据优先、MD 解析兜底，图表可靠性提升',
      '新增：快捷记录 — 拍餐照一键模式（拍完自动发送）+ 聊天页快捷 chip（喝水/记体重/加餐）',
      '修复：跨天总结清单被超时砍断 — LLM 重试循环叠加单步无兜底，LLM 变慢时击穿全局 5 分钟超时，清单定格、后续步骤全部未执行；新增步骤级超时（四个 LLM 步骤各 90s 兜底，超时标红不阻断），总超时放宽至 8 分钟，未完成步骤不再伪装成成功',
      '修复：功能菜单溢出 — 新增「提醒设置」后菜单 14 项超出手机视口且无滚动，底部入口不可见；菜单加高度约束与滚动'
    ]
  },
  {
    ver: '3.6.1', date: '2026-09-19',
    items: [
      '优化：顶栏瘦身 — 「Auto Dream」与日期徽章移入左侧功能菜单，顶栏仅保留 记忆/趋势/打卡 三个高频入口',
      '修复：打卡面板日期导航左右箭头不显示 — 原 rotate(90deg) 复用向下箭头导致图形转出可视区，新增左/右箭头图标直接引用'
    ]
  },
  {
    ver: '3.6.0', date: '2026-09-18',
    items: [
      '新增：趋势面板 — 顶栏新入口，体重折线（近30天）/ 热量柱状（近7天）/ 打卡热力图（近28天），原生 SVG 零依赖、配色跟随主题',
      '新增：数据解析层 stats-manager — 容错解析 diet/*.md 与 BODY_METRICS.md，缓存到 .meta/daily-stats.json（源文件签名变化自动重建），历史数据零迁移直接出图',
      '新增：AI 周报 — 每周日跨天自动生成上周周报（热量/体重/习惯数据驱动），写入 weekly/日期.md；趋势面板支持手动生成',
      '优化：图表数据不注入系统提示词，KV Cache 前缀命中不受影响'
    ]
  },
  {
    ver: '3.5.0', date: '2026-09-18',
    items: [
      '新增：数据备份 — 菜单「数据备份」，一键导出全部数据为 .qb.json（记忆/饮食/对话/打卡/设置），导入完整还原',
      '新增：记忆文件自动快照 — 每次跨天自动快照 PROFILE/身体指标/rules 等关键记忆文件，滚动保留最近 7 份',
      '新增：快照手动管理 — 面板内立即快照、查看快照列表、一键回滚（防 AI 误写记忆）',
      '新增：@capacitor/filesystem 插件（APK 内写入系统目录），Web 模式自动降级浏览器下载'
    ]
  },
  {
    ver: '3.4.8', date: '2026-09-18',
    items: [
      '新增：三目录同步自动化 scripts/sync-web.mjs（npm run sync / verify），build-all.ps1 接入同一脚本',
      '新增：测试基建 npm test（node:test 零依赖），46 个用例覆盖 max_tokens/熬夜跨天/cleanMessages/KV 缓存等历史 Bug 回归',
      '新增：docs/REGRESSION.md 真机回归清单，发版前逐项过',
      '优化：server.js 可测试化（cleanMessages 导出、启动主模块判断）；熬夜跨天逻辑提取为 ChatManager.getEffectiveToday()',
      '清理：删除孤儿 data-store.js 副本与根目录构建中间物，www/index.html 启动诊断回迁根目录'
    ]
  },
  {
    ver: '3.4.7', date: '2026-08-31',
    items: [
      '修复：OpenAI 格式 maxOutputTokens 配置不生效 — 非/流式 payload 加 max_tokens: baseMax',
      '优化：Anthropic 格式 maxTokens 简化为 baseMax — 去掉冗余 Math.min(baseMax, 32768)，消除写死数字'
    ]
  },
  {
    ver: '3.4.6', date: '2026-08-31',
    items: [
      '修复：跨天流程被 30s 超时砍断 — 21天习惯总结及后续步骤丢失，只剩三步；放宽到 5 分钟让 6 步全部跑完'
    ]
  },
  {
    ver: '3.4.5', date: '2026-08-31',
    items: [
      '修复：typing 气泡用时信息不显示 + 跳动周期异常 — .typing-wait 被 .typing span 规则误设为圆点，改为 :not(.typing-wait) 排除'
    ]
  },
  {
    ver: '3.4.4', date: '2026-08-31',
    items: [
      '优化：请求等待秒数从独立浮动黑条移至 typing 指示器气泡内 — 三个跳动点后显示"等待响应 · Xs"，与聊天界面风格统一'
    ]
  },
  {
    ver: '3.4.3', date: '2026-08-31',
    items: [
      '修复：跨天（每日更新）时"启动超时"误报 — 跨天总结调大模型耗时超过 20s 启动看门狗，但实际启动成功；将就绪标记提前到跨天重活之前，跨天总结不再阻塞启动就绪判定'
    ]
  },
  {
    ver: '3.4.2', date: '2026-08-31',
    items: [
      '修复：发送图片时工具调用停止 — Anthropic 格式含图片时 max_tokens 被压到 4096，K3 thinking 消耗完后工具参数未输出完即触发 max_tokens 截断；放宽到 32K',
      '新增：max_tokens 截断诊断日志 — 请求层与服务层打印 hasImages/thinkingLen/contentLen/各工具 argsLen 等信息，协助判断截断原因'
    ]
  },
  {
    ver: '3.4.1', date: '2026-08-21',
    items: [
      '修复：打卡面板无法显示 — habitOverlay 内联 display:none 优先级高于 .show 类选择器，改为统一内联 style.display 操作'
    ]
  },
  {
    ver: '3.4.0', date: '2026-08-20',
    items: [
      '优化：saveDailySummary 改为 LLM 生成 300-500 字真摘要，强制保留关键事实数据，失败降级全文拼接',
      '优化：_dataIntegrityCheck 智能过滤，保留 user 消息与图片识别 AI 回复，跳过纯文字聊天 AI 回复'
    ]
  },
  {
    ver: '3.3.0', date: '2026-08-12',
    items: [
      '新增：KV Cache 三层缓存优化 — System Prompt 结构重排，固定内容在前、动态内容在后，提升服务端缓存命中率',
      '新增：固定前缀内存缓存 — 跳过 7 次 IndexedDB 读取和字符串拼接，每次请求省约 50ms',
      '新增：客户端响应缓存（LRU+TTL）— 30 秒内相同问题直接返回缓存，跳过 API 调用',
      '优化：write_file/append_file 修改固定文件时自动失效前缀缓存'
    ]
  },
  {
    ver: '3.2.0', date: '2026-08-12',
    items: [
      '修改：默认使用非流式输出，sendMessage 和 _retryLastMessage 均改用 chat()，等待完整响应后一次性显示',
      '优化：非流式模式自带 30 次重试，弱网环境下比流式更稳定'
    ]
  },
  {
    ver: '3.1.0', date: '2026-08-11',
    items: [
      '新增：流式请求超时保护（30秒连接超时 + 90秒读取超时），防止请求无限挂起',
      '新增：流式请求自动重试（3次网络错误重试，指数退避）',
      '新增：流式中断容错 — 后台切换/网络波动时返回已接收内容而非报错',
      '新增：网络中断或出错时显示「🔄 重试」按钮',
      '新增：APP 从后台恢复时检测请求是否被中断'
    ]
  },
  {
    ver: '3.0.0', date: '2026-08-07',
    items: [
      '新增：习惯打卡功能 — 独立面板 + 聊天联动，支持 AI 推荐和用户自定义习惯',
      '新增：带数量记录的打卡（如喝水2L、跑步30分钟），支持目标设定和达成率统计',
      '新增：连续打卡天数（streak）和近7天完成率统计',
      '新增：4 个 LLM 工具 — checkin_habit / get_habit_status / suggest_habit / add_habit',
      '新增：AI 根据习惯档案推荐打卡习惯，用户可一键采纳',
      '新增：未完成习惯自动提醒（每2小时检查，与通知系统联动）',
      '新增：跨天时自动生成昨日打卡报告，注入新一天问候上下文',
      '新增：系统提示词注入今日打卡状态，AI 对话中可自然提及打卡进度'
    ]
  },
  {
    ver: '2.9.4', date: '2026-08-05',
    items: [
      '修复：settings.js 默认 maxOutputTokens 未同步更新（仍为 8192）',
      '新增：设置加载时自动升级旧 maxOutputTokens < 32768 到 32768',
      '修复：模型设置 UI、K3 预配置、重置默认中所有硬编码 8192 统一为 32768'
    ]
  },
  {
    ver: '2.9.3', date: '2026-08-05',
    items: [
      '优化：maxOutputTokens 16384 → 32768（32K），彻底避免 K3 thinking 模式下工具调用参数被截断'
    ]
  },
  {
    ver: '2.9.2', date: '2026-08-05',
    items: [
      '修复：上传图片后工具调用 JSON 解析失败 — K3 thinking 消耗过多 token 导致参数截断',
      '优化：maxOutputTokens 8192 → 16384，适配 K3 thinking 模式',
      '新增：stop_reason 检测 — max_tokens 截断时安全跳过工具执行，提示重试',
      '新增：executeTool JSON.parse 容错 — 参数解析失败不再崩溃，返回错误信息给 LLM'
    ]
  },
  {
    ver: '2.9.1', date: '2026-08-02',
    items: [
      '修复：多张图片上传时压缩输入栏导致无法发送 — 图片预览移至输入栏上方独立区域，支持换行和滚动'
    ]
  },
  {
    ver: '2.9.0', date: '2026-08-01',
    items: [
      '新增：流式输出 — LLM 回复逐字涌现，打字机效果带闪烁光标',
      '新增：思考过程展示 — 实时显示 K3 推理思考，可折叠查看',
      '新增：工具执行提示 — Function Calling 时显示⚙️执行状态',
      '新增：server.js 流式代理端点 /api/chat/stream（SSE 透传）',
      '修复：SSE 解析兼容 data: 和 data: 两种格式',
      '修复：Kimi K3 thinking_delta 块未正确处理'
    ]
  },
  {
    ver: '2.8.0', date: '2026-07-29',
    items: [
      '新增：send_notification 工具 — 大模型可发送提醒通知（喝水/吃饭/运动/称重/睡眠）',
      '新增：通知横幅 — 从顶部滑入，带图标和颜色区分类型，8秒自动关闭',
      '新增：延迟通知 — 支持 0-任意分钟延迟，重启后自动恢复待发通知',
      '新增：系统级通知 — 尝试调用浏览器 Notification API',
      '新增：通用进度遮罩和 Toast 通知组件'
    ]
  },
  {
    ver: '2.7.0', date: '2026-07-29',
    items: [
      '新增：刷新习惯总结 — 基于近 21 天对话重新分析并更新习惯档案',
      '优化：LLM 全量分析饮食、运动、作息等模式，标注频率和趋势',
      '优化：自动清理过时习惯条目，保留永久性信息（过敏等）',
      '修复：CLAUDE.md 版本号未更新导致 ask_user 指令不生效'
    ]
  },
  {
    ver: '2.6.0', date: '2026-07-23',
    items: [
      '新增：ask_user 工具 — 大模型可向用户提问并提供选项',
      '新增：底部弹窗交互 — 用户可点击选项或自行输入回答',
      '新增：支持跳过问题（×按钮）和自定义输入（回车提交）',
      '优化：弹窗从底部滑入，带动画效果，支持深色模式'
    ]
  },
  {
    ver: '2.5.0', date: '2026-07-23',
    items: [
      '新增：Kimi K3 全量预配置 — 一键切换所有模型到 K3',
      '新增：单次回复最大 Token 可配置（1024-32768）',
      '新增：推理强度可配置（low/medium/high/max）',
      '新增：上下文窗口大小从配置读取（支持 1M tokens）',
      '优化：模型设置 UI 更新，placeholder 统一为 K3 模型名',
      '优化：Anthropic API max_tokens 从配置动态读取'
    ]
  },
  {
    ver: '2.4.1', date: '2026-07-19',
    items: [
      '新增：查看上下文功能 — 可查看当前发给大模型的完整上下文',
      '包含：系统提示词、对话历史、工具定义、Token 估算'
    ]
  },
  {
    ver: '2.4.0', date: '2026-07-19',
    items: [
      '新增：模型设置功能 — 可配置视觉/对话/摘要模型',
      '新增：温度参数（0-1 滑块）控制回复创造性',
      '新增：最大工具调用轮数可配置（1-20）',
      '新增：历史注入天数可配置（0-30 天）',
      '新增：单文件截断字数可配置（100-5000）',
      '新增：设置持久化到 localStorage，恢复默认按钮',
      '优化：重建索引/重置数据/模拟次日增加二次确认'
    ]
  },
  {
    ver: '2.3.2', date: '2026-07-15',
    items: [
      '新增：Token 用量移入功能菜单',
      '调整：重建索引/重置数据/模拟次日取消隐藏，全部显示'
    ]
  },
  {
    ver: '2.3.1', date: '2026-07-15',
    items: [
      '修复：功能菜单按钮移到最左边，下拉菜单正常显示',
      '修复：日历月份切换箭头图标渲染'
    ]
  },
  {
    ver: '2.3.0', date: '2026-07-15',
    items: [
      '新增：左上角功能菜单（汉堡按钮），收纳主题/字体/更新日志/重置等功能',
      '新增：日期徽章可点击打开日历，查看历史聊天记录',
      '新增：日历支持月份切换，有记录的日期显示彩色圆点',
      '新增：点击日期查看当天的饮食记录和对话摘要',
      '优化：顶栏精简为 日期 + 记忆 + Auto Dream 三个按钮'
    ]
  },
  {
    ver: '2.2.1', date: '2026-07-15',
    items: [
      '移除：图片下方折叠分析区（与回复内容重复）'
    ]
  },
  {
    ver: '2.1.0', date: '2026-07-15',
    items: [
      '新增：新一天问候包含昨日总结 + 今日建议（LLM 生成）',
      '新增：系统提示词注入近 7 天饮食记录和对话摘要',
      '新增：系统提示词注入过敏、饮食偏好、运动情况文件',
      '新增：版本号显示，点击可查看更新日志',
      '修复：时区 Bug — 昨日日期计算改用本地时间',
      '修复：showNewDayWelcome 未 await 导致遮罩提前关闭'
    ]
  },
  {
    ver: '2.0.0', date: '2026-07-14',
    items: [
      '新增：每日总结机制 — 跨天自动 5 步流程',
      '新增：数据完整性检查 — LLM 审查对话遗漏',
      '新增：习惯学习 — 从对话提取作息/饮食/运动习惯',
      '新增：周度习惯总结（每 7 天自动触发）',
      '新增：跨天动效遮罩 — 月亮脉冲 + 步骤清单',
      '新增：近 7 天饮食/对话摘要动态注入系统提示词',
      '新增：图片消息双格式分离（UI 显示图片 / LLM 交互用纯文本）',
      '新增：双模型选择 — 图片用 kimi，文本用 glm'
    ]
  },
  {
    ver: '1.0.0', date: '2026-07-10',
    items: [
      '初始版本',
      '三栏布局：文件浏览器 / 聊天 / 工具日志',
      'Function Calling — read_file / write_file / search_files',
      'CLAUDE.md 系统提示词 v7',
      '本地文件记忆系统（IndexedDB 持久化）',
      '拍照识别食物 + 饮食记录',
      '体重追踪 + BMI 计算',
      '三种主题：深色 / 浅色 / 暖色'
    ]
  }
];

// 模型开关:true=真实大模型(讯飞 Coding Plan,需启动 node server.js)
//          false=模拟模型(离线,零配置)
const USE_REAL_LLM = true;

import { FileManager } from './file-manager.js';
import { MockLLM } from './mock-llm.js';
import { SparkLLM } from './spark-llm.js';
import { LLMService, formatSavedTextQuestion } from './llm-service.js';
import { ChatManager } from './chat-manager.js';
import { dailyMessages, messageText, PREFERENCES_PATH, snapshotSignature } from './daily-memory.js';
import { ProfileLearner } from './profile-learner.js';
import { activeHabitContext, LEARNED_HABITS_PATH } from './learned-habits.js';
import { renderLearnedHabits } from './learned-habits-view.js';
import { DietRecorder } from './diet-recorder.js';
import { AutoDream } from './auto-dream.js';
import { NotificationManager } from './notification-manager.js';
import { HabitManager } from './habit-manager.js';
import { mdToHtml, escapeHtml } from './md-render.js';
import { CHAT_TABLE, renderChatTable } from './chat-table.js';
import { loadNutritionProgress, renderNutritionProgress } from './nutrition-progress.js';
import { CALORIE_ACTIVITY, CALORIE_PLAN_PATH, calorieBasisForDate, calorieBasisLines, loadNutritionGoalState, NUTRITION_GOAL_HISTORY_PATH, saveCaloriePlan, saveNutritionGoalSnapshot, weeklyCalorieTargets } from './nutrition-goals.js';
import { DIET_FIBER_PATH, recordDietFiber } from './diet-fiber.js';
import { BODY_HISTORY_KEY, BODY_METRICS_KEY, bodyAnalysisContext, bodyMetricValue, bodyReadingLines, bodyReadingRows, bodyReportSource, estimateRestingCalories, parseBodyReportRecognition, saveBodyReport } from './body-measurements.js';
import { BODY_METRICS } from './body-metrics-schema.js';
import { buildHealthFeed, HEALTH_CATEGORIES, healthReference, loadHealthData, resolveHealthReference } from './health-feed.js';
import { chartWithReadout, renderHealthCard, renderHealthStatus, selectChartReading } from './health-view.js';
import { IndexManager, moveDate } from './index-manager.js';
import { OnDemandLoader } from './on-demand-loader.js';
import { BackupManager } from './backup-manager.js';
import { SettlementStore, settlementFailure, settlementReasonText, withSettlementLock } from './settlement-store.js';
import { BASIC_ADVICE, DailyAdvice } from './daily-advice.js';
import { SETTLEMENT_STEP_IDS, SETTLEMENT_STEP_LABELS, restoreSettlementSteps } from './settlement-steps.js';
import { StatsManager } from './stats-manager.js';
import { ExerciseManager } from './exercise-manager.js';
import { ExercisePanel } from './exercise-panel.js';
import { ExerciseTracker } from './exercise-tracker.js';
import { ExerciseLibrary } from './exercise-library.js';
import { ScaleManager, recordBodyMeasurement, parseProfileMd, AfuB1, scaleLog, getScaleLog } from './scale-manager.js';
import { PetManager } from './pet-manager.js';
import { CultivationManager } from './cultivation-manager.js';

export class App {
  constructor() {
    this.fm = new FileManager();
    this.llm = USE_REAL_LLM ? new SparkLLM() : new MockLLM();
    this.dietRecorder = new DietRecorder();
    this.indexManager = new IndexManager(this.fm);
    this.onDemandLoader = new OnDemandLoader(this.indexManager, this.fm);
    this.llmService = new LLMService(this.fm, this.llm, this.onDemandLoader);
    this.chatManager = new ChatManager(this.fm);
    this.autoDream = new AutoDream(this.fm, this.llm, this.onDemandLoader);
    this.profileLearner = new ProfileLearner(this.fm, this.llm);
    this.notificationManager = new NotificationManager(this.fm);
    this.habitManager = new HabitManager(this.fm);
    this.backupManager = new BackupManager(this.fm, APP_VERSION);
    this.settlementStore = new SettlementStore(this.fm);
    this.dailyAdvice = new DailyAdvice(this.fm);
    this._settlementLlm = USE_REAL_LLM ? new SparkLLM() : new MockLLM();
    this._settlementLearner = new ProfileLearner(this.fm, this._settlementLlm);
    this.statsManager = new StatsManager(this.fm);
    this.exerciseManager = new ExerciseManager(this.fm);
    this.exerciseTracker = new ExerciseTracker(this.fm);
    this.scaleManager = new ScaleManager(this.fm);
    this.petManager = new PetManager(this.fm);
    this.cultManager = new CultivationManager(this.fm); // 修仙系统（v3.27.0，与宠物解耦并行）
    this._petSetupSpecies = null; // 首次引导：当前选中的物种
    this._petPackOpen = false; // 旅行行李打包视图展开态
    this._cultSetupRoot = null; // 踏入仙途引导：当前选中的灵根
    this.isProcessing = false;
    this.pendingPhotos = []; // 支持多张照片
    this.sampleFoods = [
      { label: '午餐', icon: 'icon-sun', text: '这是今天的午餐', color: '#f0a070' },
      { label: '早餐', icon: 'icon-sun', text: '拍了今天的早餐', color: '#6ee7a3' },
      { label: '晚餐', icon: 'icon-moon', text: '这是晚餐', color: '#6cb6ff' },
    ];
  }

  // 单个初始化步骤的超时保护：避免某一步永久挂起导致整个启动卡死（黑屏 + 一直「加载中」）
  async _withTimeout(promise, ms, label) {
    const p = Promise.resolve(promise);
    p.catch(() => {}); // 超时后原 promise 若再报错，不触发全局未处理 rejection 弹窗
    let timer = null;
    const guard = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} 超时（${ms}ms）`)), ms);
    });
    try {
      const result = await Promise.race([p, guard]);
      clearTimeout(timer);
      return result;
    } catch (e) {
      clearTimeout(timer);
      console.warn('[Init]', e.message);
      window.__qbInitWarnings = window.__qbInitWarnings || [];
      window.__qbInitWarnings.push(e.message);
      this._initWarnings = window.__qbInitWarnings;
      return null;
    }
  }

  // 步骤级超时（区别于 _withTimeout）：超时直接抛错，由调用方步骤的 catch 捕获并标记 error，
  // 保证跨天流程单个 LLM 步骤挂起（如 SparkLLM 30 次重试循环）不会拖垮整个清单
  _stepTimeout(promise, ms, label) {
    const p = Promise.resolve(promise);
    p.catch(() => {});
    let timer = null;
    const guard = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} 超时（${Math.round(ms / 1000)}s，已跳过继续后续步骤）`)), ms);
    });
    return Promise.race([p, guard]).finally(() => clearTimeout(timer));
  }

  // 浏览器/PWA 环境适配 — 原生 APK 环境直接返回，不影响现有行为。
  // html.web-env 类是 CSS 作用域开关（安全区 padding / 输入框 16px 等），见 style.css 尾部。
  // 原生判断见 _isNativeEnv（三信号兜底，APK 被误判为浏览器是最坏情形：
  // 会误加 web-env 样式并在 https://localhost 原生壳里注册 Service Worker）。
  _isNativeEnv() {
    return !!(window.Capacitor?.isNativePlatform?.()
      || window.capacitor
      || window.androidBridge);
  }

  _setupWebEnvironment() {
    if (this._isNativeEnv()) return;
    document.documentElement.classList.add('web-env');

    // 蓝牙体脂秤：浏览器（尤其 iOS Safari，无 Web Bluetooth）必然不可用，隐藏菜单入口
    // v3.29.1：输入框上方快捷栏已改为运动/宠物/修仙入口，不再整栏隐藏
    const menuScale = document.getElementById('menuScale');
    if (menuScale) menuScale.style.display = 'none';

    // 申请持久化存储：iOS「添加到主屏幕」的 Web App 本就豁免 7 天清除，此处再防系统存储压力逐出
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } catch (e) { /* 静默：不影响启动 */ }

    // Service Worker（网络优先/离线兜底，见 sw.js）：仅浏览器注册，APK 内资产随包更新不应被缓存
    try {
      const swAllowed = 'serviceWorker' in navigator
        && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');
      if (swAllowed) navigator.serviceWorker.register('sw.js').catch(() => {});
    } catch (e) { /* 静默 */ }

    this._maybeShowPwaInstallHint();
  }

  // iOS Safari / 微信首次访问引导：教用户「添加到主屏幕」/「在 Safari 打开」。
  // 仅浏览器非 standalone 环境显示，关闭后 localStorage 记忆不再打扰。
  _maybeShowPwaInstallHint() {
    try {
      if (localStorage.getItem('qbPwaHintClosed') === '1') return;
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches
        || window.navigator.standalone === true;
      if (isStandalone) return;
      const ua = navigator.userAgent;
      let text;
      if (/MicroMessenger/i.test(ua)) {
        text = '微信内无法安装「轻伴」：点右上角「···」→ 找到「在 Safari 中打开」并用 Safari 打开本页，再按提示添加到主屏幕。';
      } else if (/iP(hone|ad|od)/i.test(ua)) {
        text = '把轻伴装到桌面：点 Safari 底部中间的「分享」按钮 ⬆️ →「添加到主屏幕」，即可像 App 一样全屏使用。';
      } else {
        return; // 桌面浏览器 / Android Chrome 有各自的安装提示机制，不打扰
      }
      const el = document.createElement('div');
      el.className = 'pwa-hint';
      const span = document.createElement('span');
      span.textContent = text;
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.type = 'button';
      btn.textContent = '知道了';
      btn.addEventListener('click', () => {
        localStorage.setItem('qbPwaHintClosed', '1');
        el.remove();
      });
      el.appendChild(span);
      el.appendChild(btn);
      document.body.appendChild(el);
    } catch (e) { /* 静默：引导条失败不影响功能 */ }
  }

  async init() {
    // 浏览器/PWA 环境适配（内部自判，原生 APK 无副作用）
    this._setupWebEnvironment();
    // ===== 启动阶段追踪：每步打标记，超时横幅可显示「卡在哪一步」 =====
    window.__qbStage = 'fm.init';
    // 初始化文件存储：加超时与容错。
    // IndexedDB 卡死会让整个启动永久挂起（表现为黑屏 + 一直「加载中」），
    // 因此超时后继续启动并标记存储不可用，让界面正常显示并给出明确提示。
    try {
      await this._withTimeout(this.fm.init(), 6000, 'fm.init（IndexedDB）');
    } catch (e) {
      console.error('[App] 存储初始化失败:', e);
      this._storageError = (e && e.message) ? e.message : String(e);
    }

    window.__qbStage = 'initTheme';
    this.initTheme();       // 初始化主题(从 localStorage 恢复)
    window.__qbStage = 'initFontScale';
    this.initFontScale();   // 初始化字体大小(从 localStorage 恢复)
    window.__qbStage = 'bindEvents';
    this.bindEvents();
    window.__qbStage = 'registerCallbacks';
    this._registerNotificationCallback(); // 注册 send_notification 工具回调
    this._registerHabitCallbacks(); // 注册习惯打卡工具回调
    this._registerExerciseCallbacks(); // 注册运动记录工具回调（v3.22.0）
    this._registerPetCallbacks(); // 注册宠物状态/照料工具回调（v3.23.0）
    this._registerCultivationCallbacks(); // 注册修仙状态/洞府工具回调（v3.27.0）
    window.__qbStage = 'notificationManager.init';
    await this._withTimeout(this.notificationManager.init(), 4000, 'notificationManager.init');
    this._startHabitReminderCheck(); // 启动未完成习惯提醒检查（前台横幅路径）
    window.__qbStage = 'syncDailyReminders';
    // 注册系统级每日定点提醒（晨间问候/打卡提醒/晚间复盘 — 权限未授予时静默跳过原生注册）
    await this._withTimeout(this._syncDailyReminders(), 8000, 'syncDailyReminders');
    window.__qbStage = 'renderFileTree';
    await this._withTimeout(this.renderFileTree(), 4000, 'renderFileTree');
    this.updateContextInfo();

    // 加载持久化的 token 用量
    window.__qbStage = 'loadTokenUsage';
    await this._withTimeout(this.chatManager.loadTokenUsage(), 4000, 'loadTokenUsage');
    this.updateTokenBar();

    window.__qbStage = 'dayRollover';
    let saved = await this._withTimeout(this.chatManager.loadHistory(), 4000, 'loadHistory');
    if (this.fm.db) {
      try {
        const prepared = await this._prepareSettlement();
        saved = prepared?.live || saved;
        if (prepared) this._adoptSettlementLedger(prepared.ledger);
      } catch (error) {
        console.warn('[结算] 无法准备跨天队列', error.name);
      }
    }
    this._applyLiveHistory(saved || { date: this.chatManager.getEffectiveToday(), history: [] });
    this._renderSettlementStatus();
    if (this._rolloverPending && !this._rolloverPending.completedAt) void this._runRolloverQueueInBackground();

    // 首次使用 → 弹出引导收集基本信息
    window.__qbStage = 'fm.isFirstTime';
    const firstTime = await this._withTimeout(this.fm.isFirstTime(), 5000, 'fm.isFirstTime');
    this._dailyAdviceReady = !firstTime;
    if (firstTime) {
      this.showOnboarding();
    } else {
      if (!this.chatManager.history.length) this.showWelcome();
      void this._refreshDailyAdvice();
    }
    if (!firstTime && window.history.state?.qingbanHealth) this._showHealthPage(window.history.state.qingbanHealth);

    // 启动后台日期检测（每分钟检查一次，支持运行中跨天自动总结）
    this._startDayCheckTimer();
  }

  // 后台定时检测日期变化（凌晨也会触发）
  _startDayCheckTimer() {
    // 每 60 秒检查一次（APP 在前台时）——顺带做晚间草稿预生成判断
    this._dayCheckInterval = setInterval(() => {
      this._checkDayRollover();
      if (this._healthToday && this._healthToday !== this.chatManager.getEffectiveToday()) this._scheduleHealthRefresh();
      this._maybePregenerateDraft();
    }, 60000);

    // 方式1：浏览器 visibilitychange 事件
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this._backgroundedAt = Date.now();
        void this._syncNightlySettlement();
      } else {
        this._checkDayRollover();
        this._checkBackgroundInterruption();
        this._scheduleHealthRefresh();
      }
    });

    // 方式2：window focus 事件（切回 APP 时触发）
    window.addEventListener('focus', () => {
      this._checkDayRollover();
      this._scheduleHealthRefresh();
    });

    // 原生 onResume 比仅依赖 WebView 的 visibility/focus 更可靠。
    const native = window.Capacitor?.Plugins?.NightlySettlement;
    native?.addListener?.('resume', () => {
      this._checkDayRollover();
      this._checkBackgroundInterruption();
      this._refreshExercisePanelIfOpen();
      this._scheduleHealthRefresh();
    });
    window.addEventListener('online', () => this._checkDayRollover({ retry: true }));
    void this._syncNightlySettlement();

    this._markAppReady();
  }

  // 标记应用已就绪：置 __qbAppReady、隐藏启动超时横幅、提示存储错误
  // 跨天流程开始前即可调用 — 跨天总结是增值任务，不应阻塞"启动就绪"判定
  _markAppReady() {
    if (window.__qbAppReady) return; // 幂等
    window.__qbStage = 'done';
    window.__qbAppReady = true;
    if (window.__qbHideFatal) window.__qbHideFatal();
    if (this._storageError) {
      this.showToast('存储不可用', `数据可能无法读取/保存：${this._storageError}`, 'error');
    }
  }

  // 后台恢复后检查请求是否中断
  _checkBackgroundInterruption() {
    if (!this.isProcessing || !this._backgroundedAt) return;
    const bgDuration = Date.now() - this._backgroundedAt;
    this._backgroundedAt = null;

    // 后台超过 5 秒，请求可能已中断
    if (bgDuration > 5000) {
      console.log(`[BG Recovery] 后台 ${bgDuration}ms，检查请求中断`);
      // 等待 3 秒看请求是否自行恢复
      setTimeout(() => {
        if (this.isProcessing) {
          // 请求仍在进行 — 可能连接还活着，让它继续
          // _readWithTimeout 会在 90 秒后超时
          console.log('[BG Recovery] 请求仍在进行，等待超时或完成');
        }
      }, 3000);
    }
  }

  _prepareSettlement({ background = false } = {}) {
    if (!this.fm.db) return null;
    return withSettlementLock('live-chat', () => this.settlementStore.prepare(this.chatManager.getEffectiveToday()),
      { requireShared: background });
  }

  _applyLiveHistory(live) {
    if (this.chatManager.currentDate !== live.date) this._lastSendContext = null;
    this.chatManager.currentDate = live.date;
    this.chatManager.history = Array.isArray(live.history) ? live.history : [];
    this._cleanupPhotoMessages();
    document.getElementById('chatMessages').innerHTML = '';
    this.renderChatHistory(this.chatManager.history);
    this.updateDateBadge();
    this.updateContextInfo();
  }

  _adoptSettlementLedger(ledger) {
    this._rolloverYesterday = ledger.days[moveDate(this.chatManager.getEffectiveToday(), -1)] || null;
    this._renderSettlementStatus();
    if (this._rolloverBgActive) return;
    const days = Object.values(ledger.days).sort((a, b) => b.date.localeCompare(a.date));
    this._rolloverPending = days.find(day => !day.completedAt) || days[0] || null;
  }

  async _checkDayRollover({ retry = false } = {}) {
    if (this._isRolloverProcessing || this.isProcessing || !this.fm.db) return;
    const effective = this.chatManager.getEffectiveToday();
    if (effective < this.chatManager._getToday() && !this._lateNightNotified) {
      this._lateNightNotified = true;
      this.addMessage('system', '🌙 凌晨 4 点前仍记在前一天。');
    } else if (new Date().getHours() >= 4) this._lateNightNotified = false;

    this._isRolloverProcessing = true;
    try {
      const prepared = await this._prepareSettlement();
      if (!prepared || this.isProcessing) return;
      if (prepared.live.date !== this.chatManager.currentDate) this._applyLiveHistory(prepared.live);
      this._adoptSettlementLedger(prepared.ledger);
      if (this._rolloverPending && !this._rolloverPending.completedAt) void this._runRolloverQueueInBackground({ force: retry });
      if (this._dailyAdviceReady) void this._refreshDailyAdvice();
    } catch (error) {
      console.warn('[结算] 日期检查失败', error.name);
    } finally {
      this._isRolloverProcessing = false;
    }
  }

  // 清理历史中所有残留的旧格式图片消息，转换为新格式
  // 新格式: content 为纯文本(给LLM), _displayPhotos 存图片(给UI)
  _cleanupPhotoMessages() {
    let cleaned = 0;
    for (let i = 0; i < this.chatManager.history.length; i++) {
      const msg = this.chatManager.history[i];
      if (msg.role === 'user' && Array.isArray(msg.content)) {
        const hasImage = msg.content.some(c => c.type === 'image_url');
        if (hasImage) {
          const textPart = msg.content.find(c => c.type === 'text');
          const originalText = textPart ? textPart.text : '图片消息';
          const imgs = msg.content.filter(c => c.type === 'image_url').map(c => c.image_url.url);
          // 查找下一条 AI 回复作为图片识别摘要
          let aiSummary = '';
          if (i + 1 < this.chatManager.history.length && this.chatManager.history[i + 1].role === 'assistant') {
            aiSummary = (this.chatManager.history[i + 1].content || '').slice(0, 300);
          }
          // 转为新格式：纯文本 content + _displayPhotos 保留图片给 UI
          this.chatManager.history[i] = {
            role: 'user',
            content: aiSummary
              ? `${originalText}\n[图片已识别，AI分析: ${aiSummary}]`
              : `${originalText}\n[图片消息]`,
            _displayPhotos: imgs
          };
          cleaned++;
        }
      }
    }
    if (cleaned > 0) {
      this.chatManager.saveHistory();
      console.log(`[Cleanup] 清理了 ${cleaned} 条旧图片消息，已转换为新格式（图片保留给UI显示）`);
    }
  }

  _resumeRolloverPending(pending, { retryHabits = false } = {}) {
    return this._runRolloverQueueInBackground({ force: true, onlyDate: pending.date,
      source: 'manual', retryHabits });
  }

  async _runRolloverQueueInBackground({ source = 'foreground', force = false, onlyDate, retryHabits = false,
    deadline = Infinity, canCallModel = navigator.onLine !== false, modelAvailable = true } = {}) {
    if (this._rolloverBgActive || !this.fm.db) return 'waiting';
    this._rolloverBgActive = true;
    try {
      return await withSettlementLock('settlement', async () => {
        const background = source === 'android';
        this._settlementLlm._refreshConn?.();
        const modelConfigured = modelAvailable && (!this._isNativeEnv() || !!this._settlementLlm.apkMode);
        const ledger = await this.settlementStore.load();
        const today = this.chatManager.getEffectiveToday();
        const days = Object.values(ledger.days).filter(day => !day.completedAt && day.date < today)
          .sort((a, b) => a.date.localeCompare(b.date));
        let result = 'done';
        let previousPending = false;
        let lastDay;
        for (const day of days) {
          if (Date.now() + 5000 >= deadline) return 'budget';
          if (onlyDate && day.date !== onlyDate) continue;
          if (!force && day.retryAt > Date.now()) {
            result = day.retryReason === 'model-config' ? 'model-config' : 'waiting';
            previousPending ||= day.queue.steps.some(step => step.status !== 'done' && step.id !== 'refreshReminders');
            continue;
          }
          this._rolloverPending = day;
          lastDay = day;
          this._settlementRun = { id: Date.now(), source, deadline, canCallModel, modelConfigured, previousPending };
          day.startedAt ||= new Date().toISOString();
          day.source = source;
          this._showRolloverStrip();
          await this._logSettlement({ phase: 'run-start' });
          try {
            await this.handleDayRollover(day.date, day.history, { retryHabits });
            day.queue.steps = day.queue.steps.filter(step => step.status === 'done' || this._rolloverAttemptedSteps.has(step.id));
            await this._persistRolloverQueue();
          } catch (error) {
            await this._logSettlement({ phase: 'run-end', reason: settlementFailure(error) });
            throw error;
          }
          const unfinished = day.queue.steps.filter(step => step.status !== 'done');
          if (unfinished.length) {
            day.retryReason = unfinished.find(step => step.reason === 'budget')?.reason
              || unfinished.find(step => ['offline', 'model-config'].includes(step.reason))?.reason || 'partial';
            day.retryAt = Date.now() + (day.retryReason === 'budget' ? 0 : 15 * 60000);
            result = day.retryReason;
            previousPending ||= unfinished.some(step => step.id !== 'refreshReminders');
          } else {
            day.completedAt = new Date().toISOString();
            day.history = [];
            delete day.retryAt;
            delete day.retryReason;
          }
          await this._persistRolloverQueue();
          await this._logSettlement({ phase: 'run-end', reason: unfinished.length ? 'partial' : 'done',
            elapsed: Date.now() - this._settlementRun.id });
          if (!background) {
            this.llmService._fixedFiles.forEach(path => this.llmService._invalidatePrefixCache(path));
          }
        }
        if (!background && lastDay) {
          this._rolloverPending = [...days].reverse().find(day => !day.completedAt) || lastDay;
        }
        return result;
      }, { requireShared: source === 'android' }) || 'waiting';
    } catch (error) {
      console.warn('[结算] 执行失败', error.name);
      this._renderSettlementStatus();
      return 'failed';
    } finally {
      clearTimeout(this._settlementStepTimer);
      this._settlementStepAbort?.abort();
      this._settlementStepAbort = null;
      this._activeSettlementStep = null;
      this._settlementLlm.settlementTrace = null;
      this._settlementLlm.settlementSignal = null;
      this._settlementRun = null;
      this._rolloverBgActive = false;
      this._renderSettlementStatus();
      if (this._rolloverDetailOpen) this._renderRolloverDetail();
    }
  }

  async _persistRolloverQueue() {
    const day = this._rolloverPending;
    if (!day) return;
    await this.settlementStore.saveDay(day);
    if (day.date === moveDate(this.chatManager.getEffectiveToday(), -1)) this._rolloverYesterday = day;
    this._renderSettlementStatus();
  }

  async _logSettlement(event) {
    const run = this._settlementRun;
    if (!run) return;
    try {
      await this.settlementStore.event({ date: this._rolloverPending?.date, source: run.source, run: run.id, ...event });
    } catch (error) {
      console.warn('[结算] 调试记录写入失败', error.name);
    }
  }

  _showRolloverStrip() {
    const queue = this._rolloverPending.queue;
    queue.steps = restoreSettlementSteps(queue.steps);
    this._rolloverAttemptedSteps = new Set();
    this._renderSettlementStatus();
    if (this._rolloverDetailOpen) this._renderRolloverDetail();
  }

  // 返回 false 表示该步骤已完成，续跑时保留结果。
  async _beginRolloverStep(id) {
    const steps = this._rolloverPending?.queue?.steps;
    if (!steps) return true;
    if (steps.some(step => step.id === id && step.status === 'done')) return false;
    this._rolloverAttemptedSteps.add(id);
    const label = SETTLEMENT_STEP_LABELS[id];
    const order = SETTLEMENT_STEP_IDS.indexOf(id);
    const index = steps.findIndex(step => SETTLEMENT_STEP_IDS.indexOf(step.id) >= order);
    const old = steps.find(step => step.id === id);
    const running = { id, label, status: 'running', attempt: (old?.attempt || 0) + 1 };
    if (index < 0) steps.push(running);
    else steps.splice(index, Number(steps[index].id === id), running);
    const run = this._settlementRun;
    const local = ['habitReport', 'petTick', 'cultTick', 'memorySnapshot', 'rebuildIndex', 'refreshReminders'].includes(id)
      || (['dailySummary', 'integrityCheck'].includes(id) && !this._rolloverPending.history.length);
    const dependsOnSummary = ['habitRefresh', 'weeklyHabitSummary', 'weeklyReport', 'memorySnapshot', 'autoDream'].includes(id);
    const blocked = dependsOnSummary && steps.some(step => step.id === 'dailySummary' && step.status !== 'done');
    const previousPending = run?.previousPending && !local;
    const reason = Date.now() + 5000 >= (run?.deadline ?? Infinity) ? 'budget'
      : blocked || previousPending ? 'dependency'
      : !local && !run?.modelConfigured ? 'model-config'
      : !local && !run?.canCallModel ? 'offline' : null;
    if (reason && run) {
      running.status = 'deferred';
      running.reason = reason;
      running.attempt = old?.attempt || 0;
      await this._persistRolloverQueue();
      await this._logSettlement({ step: id, phase: 'step-end', reason });
      return false;
    }
    running.started = Date.now();
    this._activeSettlementStep = running;
    if (run?.source === 'android' && !local) {
      const abort = new AbortController();
      this._settlementLlm.settlementSignal = abort.signal;
      this._settlementStepTimer = setTimeout(() => abort.abort(), Math.max(1, run.deadline - Date.now() - 2000));
      this._settlementStepAbort = abort;
    }
    this._settlementLlm.settlementTrace = event => {
      if (this._activeSettlementStep === running) this._traceSettlementRequest(event);
    };
    await this._persistRolloverQueue();
    await this._logSettlement({ step: id, phase: 'step-start', attempt: running.attempt });
    if (this._rolloverDetailOpen) this._renderRolloverDetail();
    return true;
  }

  async _updateRolloverStep(id, status, error = null, note = null) {
    const step = this._rolloverPending?.queue?.steps.find(step => step.id === id);
    if (!step) return;
    step.status = status;
    if (error) {
      step.reason = settlementFailure({ message: error });
      step.error = settlementReasonText(step.reason);
    }
    if (note) step.note = note;
    clearTimeout(this._settlementStepTimer);
    this._settlementStepAbort?.abort();
    this._settlementStepAbort = null;
    this._activeSettlementStep = null;
    this._settlementLlm.settlementTrace = null;
    this._settlementLlm.settlementSignal = null;
    await this._persistRolloverQueue();
    await this._logSettlement({ step: id, phase: 'step-end', reason: step.reason || status,
      elapsed: Date.now() - (step.started ?? Date.now()), attempt: step.attempt });
    if (this._rolloverDetailOpen) this._renderRolloverDetail();
  }

  _traceSettlementRequest(event, recordDate) {
    const step = this._activeSettlementStep;
    if (!step) return;
    const phase = event.type === 'output' ? event.channel : event.type === 'done' ? 'response-end'
      : event.type === 'error' ? 'request-error' : event.type;
    if (!['request', 'sent', 'headers', 'bytes', 'reasoning', 'content', 'response-end', 'timeout', 'request-error'].includes(phase)) return;
    if (phase === 'request' || this._settlementRequestStep !== step) {
      this._settlementRequestStart = event.at;
      this._settlementRequestStep = step;
      this._settlementRequestFirst = new Set();
      this._settlementRequestCount = phase === 'request' ? (step.requestCount = (step.requestCount || 0) + 1) : 1;
    }
    if (['reasoning', 'content'].includes(phase)) {
      if (this._settlementRequestFirst.has(phase)) return;
      this._settlementRequestFirst.add(phase);
    }
    void this._logSettlement({ step: step.id, phase, recordDate, elapsed: event.at - this._settlementRequestStart,
      http: event.status, requestId: event.requestId, attempt: this._settlementRequestCount });
  }

  _renderSettlementStatus() {
    const strip = document.getElementById('rolloverStrip');
    if (!strip) return;
    const yesterday = moveDate(this.chatManager.getEffectiveToday(), -1);
    const day = this._rolloverYesterday?.date === yesterday ? this._rolloverYesterday : null;
    const steps = day?.queue?.steps || [];
    const done = steps.filter(step => step.status === 'done').length;
    const running = this._settlementRun && this._rolloverPending?.date === yesterday && !day?.completedAt;
    let message;
    if (day?.completedAt) {
      const time = new Date(day.completedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
      const source = { android: '后台', foreground: '打开后', manual: '手动' }[day.source];
      message = steps.length ? ['昨日结算完成', source, time].filter(Boolean).join(' · ') : '昨日结算无须执行步骤';
    } else if (running) {
      const habit = this._rolloverHabitProgress;
      message = ['昨日结算中', this._activeSettlementStep?.label, habit?.date].filter(Boolean).join(' · ');
    } else if (day) {
      const needsRetry = day.retryReason || steps.some(step => ['error', 'deferred'].includes(step.status));
      if (needsRetry) message = `昨日结算待续跑 · ${done} 步已完成`;
      else if (day.startedAt || steps.length) message = `昨日结算已开始 · ${done} 步已完成`;
      else message = '昨日结算待开始';
    } else {
      message = '昨日暂无结算记录';
    }
    strip.dataset.notice = `${yesterday}:${day?.completedAt ? 'done' : 'pending'}`;
    strip.hidden = localStorage.getItem(SETTLEMENT_SEEN_KEY) === strip.dataset.notice;
    strip.classList.toggle('done', !!day?.completedAt);
    strip.classList.toggle('error', !day?.completedAt && !running && !!day?.startedAt);
    strip.classList.toggle('running', !!running);
    const label = document.getElementById('rolloverStripText');
    if (label.textContent !== message) label.textContent = message;
  }

  _settlementDetailDay() {
    return this._showYesterdaySettlement ? this._rolloverYesterday : this._rolloverPending;
  }

  _openRolloverDetail({ yesterday = false } = {}) {
    this._showYesterdaySettlement = yesterday;
    this._rolloverDetailOpen = true;
    document.getElementById('rolloverOverlay').style.display = 'flex';
    this._renderRolloverDetail();
    void this._updateSettlementDiagnostics();
    clearInterval(this._settlementDiagnosticTimer);
    this._settlementDiagnosticTimer = setInterval(async () => {
      try {
        if (!this._rolloverBgActive) {
          this._adoptSettlementLedger(await this.settlementStore.load());
          this._renderRolloverDetail();
        }
        if (document.getElementById('settlementDiagnostics').open) await this._updateSettlementDiagnostics();
      } catch (_) { /* 下次刷新重试 */ }
    }, 2500);
  }

  _closeRolloverDetail() {
    document.getElementById('rolloverOverlay').style.display = 'none';
    this._rolloverDetailOpen = false;
    clearInterval(this._settlementDiagnosticTimer);
    this._refreshHabitProgressDisplay();
  }

  _renderRolloverDetail() {
    const box = document.getElementById('rolloverDetailList');
    if (!box) return;
    const pending = this._settlementDetailDay();
    document.getElementById('rolloverTitle').textContent = pending?.date ? `${pending.date} 结算` : '昨日结算';
    document.getElementById('retrySettlement').hidden = this._rolloverBgActive || !pending || !!pending.completedAt;
    const steps = pending?.queue.steps || [];
    if (steps.length === 0) {
      box.textContent = pending && this._rolloverBgActive && pending.date === this._rolloverPending?.date
        ? '正在准备结算步骤…' : '暂时没有结算步骤记录';
      return;
    }
    const icon = status => status === 'done' ? '✅' : status === 'error' ? '⚠️' : '⏳';
    const markup = steps
      .map((s) => {
        const note = s.error || s.note || (s.reason ? settlementReasonText(s.reason) : '')
          || (s.status === 'running' ? this._rolloverBgActive ? '进行中' : '已开始，尚无完成记录' : '');
        let sub = note ? `<div class="rollover-detail-sub${s.error ? ' rollover-detail-error' : ''}">${escapeHtml(note)}</div>` : '';
        if (s.id === 'habitRefresh' && s.status === 'running' && this._rolloverBgActive) {
          sub = '<div class="rollover-detail-sub rollover-habit-progress" data-rollover-habit-progress>准备刷新习惯总结</div>';
        }
        const retry = s.id === 'habitRefresh' && ['error', 'deferred'].includes(s.status) && !this._rolloverBgActive
          ? '<button class="btn" data-rollover-retry-habits type="button">继续补齐</button>' : '';
        const trace = s.id === 'habitRefresh' && (this._rolloverHabitProgress || this._habitRequestTraces?.length)
          ? '<button class="btn" data-habit-trace type="button">请求详情</button>' : '';
        return `<div class="rollover-detail-row"><span class="rollover-detail-icon">${icon(s.status)}</span><div class="rollover-detail-body"><div>${escapeHtml(s.label)}</div>${sub}${trace}${retry}</div></div>`;
      })
      .join('');
    if (box.innerHTML !== markup) box.innerHTML = markup;
    this._refreshHabitProgressDisplay();
  }

  _habitProgressText(progress) {
    const lines = [];
    if (progress.date) lines.push(`${progress.date} · 本轮第 ${progress.batchNumber}/${progress.batchCount} 天`);
    else if (progress.batchDays) lines.push(`本次复核 ${progress.batchDays} 天`);

    const stage = HABIT_PROGRESS_STAGES[progress.phase];
    if (progress.phase === 'waiting') {
      const now = Date.now();
      const elapsed = Math.max(0, Math.floor((now - progress.startedAt) / 1000));
      const remaining = Math.max(0, Math.ceil((progress.deadline - now) / 1000));
      lines.push(`${stage} · 已等 ${elapsed} 秒 · 剩余 ${remaining} 秒`);
      const limit = `输出上限 ${progress.maxOutputTokens.toLocaleString('zh-CN')} token`;
      lines.push([HABIT_PROGRESS_RETRIES[progress.retryReason], limit].filter(Boolean).join(' · '));
    } else {
      lines.push(stage);
    }

    if (progress.remainingDays !== undefined) {
      const deferred = progress.deferredDays ? ` · 本轮待重试 ${progress.deferredDays} 天` : '';
      const changes = progress.changes ? ` · 补充 ${progress.changes} 条证据` : '';
      lines.push(`本轮已保存 ${progress.savedDays} 天 · 待处理 ${progress.remainingDays} 天${deferred}${changes}`);
    }
    return lines.join('\n');
  }

  _refreshHabitProgressDisplay() {
    const rollover = this._rolloverDetailOpen ? this._rolloverHabitProgress : null;
    const manual = this._manualHabitProgress;
    if (rollover) {
      const el = document.querySelector('[data-rollover-habit-progress]');
      if (el) el.textContent = this._habitProgressText(rollover);
    }
    if (manual) this.updateProgress(this._habitProgressText(manual));
    if (this._habitTraceOpen) this._queueHabitTraceRender();

    const waiting = rollover?.phase === 'waiting' || manual?.phase === 'waiting';
    if (waiting && !this._habitProgressTimer) {
      this._habitProgressTimer = setInterval(() => this._refreshHabitProgressDisplay(), 1000);
    } else if (!waiting && this._habitProgressTimer) {
      clearInterval(this._habitProgressTimer);
      this._habitProgressTimer = null;
    }
  }

  _recordHabitTrace(progress) {
    const event = progress.trace;
    const traces = this._habitRequestTraces ||= [];
    if (event.type === 'request') {
      traces.push({ ...event, date: progress.date, content: '', reasoning: '' });
      if (traces.length > 16) traces.shift();
    } else {
      const trace = traces.at(-1);
      if (!trace) return;
      if (event.type === 'analysis') {
        Object.assign(trace, { analysisStage: event.stage, analysisAt: event.at, analysisError: event.message });
      } else if (trace.finishedAt) return;
      switch (event.type) {
        case 'sent':
          trace.sentAt = event.at;
          break;
        case 'headers':
          Object.assign(trace, { headersAt: event.at, status: event.status, requestId: event.requestId, buffered: event.buffered });
          break;
        case 'bytes':
          trace.bytesAt = event.at;
          break;
        case 'output': {
          const key = event.channel === 'reasoning' ? 'reasoning' : 'content';
          const first = key === 'reasoning' ? 'reasoningAt' : 'contentAt';
          trace[first] ??= event.at;
          const limit = 65536;
          if (trace[key].length <= limit) {
            const joined = trace[key] + event.text;
            trace[key] = joined.length > limit ? joined.slice(0, limit) + '\n…界面预览已到上限' : joined;
          }
          break;
        }
        case 'done':
        case 'error':
        case 'timeout':
          Object.assign(trace, { finishedAt: event.at, result: event.type, stopReason: event.stopReason, usage: event.usage,
            error: event.message });
          break;
      }
    }
    if (this._habitTraceOpen) this._queueHabitTraceRender();
  }

  _queueHabitTraceRender() {
    if (this._habitTraceFrame) return;
    this._habitTraceFrame = requestAnimationFrame(() => {
      this._habitTraceFrame = null;
      if (this._habitTraceOpen) this._renderHabitTrace();
    });
  }

  _openHabitTrace() {
    this._habitTraceOpen = true;
    const traces = this._habitRequestTraces || [];
    const last = traces.at(-1);
    this._habitTraceSelection = last?.finishedAt
      ? traces.slice().reverse().find(trace => trace.result === 'error' || trace.result === 'timeout' || trace.analysisError) || null : null;
    document.getElementById('habitTraceOverlay').style.display = 'flex';
    this._renderHabitTrace();
  }

  _habitTraceStage(trace) {
    if (!trace.headersAt) return trace.transport === 'Android 原生流式' && !trace.sentAt
      ? '正在连接并发送请求' : '等待 HTTP 响应头';
    if (trace.status < 200 || trace.status >= 300) return `HTTP ${trace.status}`;
    if (trace.contentAt) return '接收正文';
    if (trace.reasoningAt) return '已收到推理片段，等待正文';
    if (trace.buffered) return '等待整包正文';
    if (trace.bytesAt) return '已收到响应数据，等待有效输出';
    return '等待首批响应数据';
  }

  _renderHabitTrace() {
    const traces = this._habitRequestTraces || [];
    const trace = traces.includes(this._habitTraceSelection) ? this._habitTraceSelection : traces.at(-1);
    const select = document.getElementById('habitTraceSelect');
    const options = ['<option value="">跟随最新请求</option>', ...traces.map((request, index) => {
      const date = request.date || '手动复核';
      const outcome = request.analysisError ? '回复后失败' : request.analysisStage === 'saved' ? '已保存'
        : { done: '已返回', error: '失败', timeout: '超时' }[request.result] || '进行中';
      return `<option value="${index}">${escapeHtml(date)} · 第 ${index + 1} 次 · ${outcome}</option>`;
    })].join('');
    if (select.dataset.options !== options) {
      select.innerHTML = options;
      select.dataset.options = options;
    }
    select.value = trace && trace === this._habitTraceSelection ? String(traces.indexOf(trace)) : '';
    const setText = (id, text) => {
      const el = document.getElementById(id);
      if (el.textContent !== text) el.textContent = text;
    };
    if (trace) {
      const stage = this._habitTraceStage(trace);
      const state = trace.result === 'done' ? '已收到完整回复'
        : trace.result === 'timeout' ? `超时 · ${stage}`
        : trace.result === 'error' ? `请求失败 · ${stage}` : stage;
      const analysis = {
        verify: '正在核验习惯证据', verifyError: '习惯证据核验失败', save: '正在保存习惯证据',
        saved: '已核验并保存', skipped: '本批记录已由另一次结算处理', saveError: '保存习惯证据失败',
      }[trace.analysisStage];
      const route = [trace.model, trace.protocol, trace.transport, trace.buffered || trace.mode === 'buffered' ? '整包返回' : 'SSE 流式']
        .filter(Boolean).join(' · ');
      const reasoning = trace.reasoningConfig;
      const requested = { low: '低', medium: '中等', high: '高' }[reasoning?.requested];
      const effort = reasoning && [
        requested && `推理设置 ${requested}`,
        reasoning.sent != null ? `发送 ${reasoning.field}=${reasoning.sent}${typeof reasoning.sent === 'number' ? ' token' : ''}` : '推理使用供应商默认',
        reasoning.fallback && '接口拒绝推理参数',
      ].filter(Boolean).join(' · ');
      const active = trace.finishedAt ? state : `${state} · 已等 ${Math.max(0, Math.floor((Date.now() - trace.at) / 1000))} 秒`;
      setText('habitTraceState', [active, analysis, route, effort, trace.endpoint, trace.error || trace.analysisError].filter(Boolean).join('\n'));
      const milestones = [
        ['请求已发送', trace.sentAt], ['响应头', trace.headersAt], ['首批字节', trace.bytesAt],
        ['首段推理', trace.reasoningAt], ['首段正文', trace.contentAt], ['网络结束', trace.finishedAt],
        ['写入完成', trace.analysisStage === 'saved' && trace.analysisAt],
      ].filter(([, at]) => at).map(([label, at]) => `${label} ${((at - trace.at) / 1000).toFixed(1)} 秒`);
      const info = [
        trace.status && `HTTP ${trace.status}`, trace.requestId && `请求 ID ${trace.requestId}`,
        trace.stopReason && `结束原因 ${trace.stopReason}`,
        trace.usage?.input != null && `输入 ${trace.usage.input} token`,
        trace.usage?.output != null && `输出 ${trace.usage.output} token`,
        trace.usage?.reasoning != null && `推理 ${trace.usage.reasoning} token`,
      ].filter(Boolean);
      setText('habitTraceTiming', [milestones.join(' · '), info.join(' · ')].filter(Boolean).join('\n'));
    } else {
      setText('habitTraceState', '等待发起模型请求');
      setText('habitTraceTiming', '');
    }
    setText('habitTraceInput', trace?.input || '');
    setText('habitTraceOutput', trace?.content || (trace?.finishedAt ? '本次没有收到正文' : '等待正文'));
    document.getElementById('habitTraceReasoningBlock').hidden = !trace?.reasoning;
    setText('habitTraceReasoning', trace?.reasoning || '');
  }

  // ===== 层1 · 晚间草稿预生成（22:00+ 静默生成当日摘要，跨天时秒过摘要步骤）=====
  async _maybePregenerateDraft() {
    if (this._dailyDraftActive || this._rolloverBgActive || this.isProcessing) return;
    this._dailyDraftActive = true;
    try {
      const now = new Date();
      const today = this.chatManager.currentDate;
      if (now.getHours() < 22 || today !== this.chatManager._getToday()) return;
      const messages = dailyMessages(this.chatManager.history);
      const signature = await snapshotSignature(messages);
      let marker = null;
      try {
        marker = JSON.parse((await this.fm.readFile(DRAFT_KEY)) || 'null');
      } catch (_) {}
      if (marker && marker.date !== today) marker = null; // 旧日期的草稿标记视为无
      const decision = ChatManager.pregenerateDraftDecision({
        marker,
        historyLen: messages.length,
        signature,
        now,
      });
      if (!decision.run) return;
      const attempt = JSON.stringify({ date: today, signature, lastAttempt: now.toISOString() });
      await this.fm.writeFile(DRAFT_KEY, attempt);
      const result = await this.chatManager.prepareDailySummary(this.llm, messages, today);
      if (result && this.chatManager.currentDate === today && !this._rolloverBgActive) {
        await this.fm.updateFiles([DRAFT_KEY], current => current[DRAFT_KEY] === attempt
          ? { [DRAFT_KEY]: JSON.stringify({ ...JSON.parse(attempt), result }) } : {});
      }
    } catch (e) {
      console.warn('[晚间草稿] 预生成失败（不影响跨天流程）:', e.message);
    } finally {
      this._dailyDraftActive = false;
    }
  }

  // 跨天处理由前后台共用的持久化队列驱动：
  // 昨日摘要（从快照生成） → 数据完整性检查 → 学习习惯 → 打卡报告 → 周度总结/AI周报(条件)
  // → 记忆快照 → 重建索引 → 提醒刷新 → Auto Dream
  // 日期切换和旧对话快照由 SettlementStore 一起提交。
  async handleDayRollover(yesterdayDate, yesterdayHistory = [], { retryHabits = false } = {}) {
    const reportDay = moveDate(yesterdayDate, 1);
    const cfg = { ...window.QINGBAN_SETTINGS?.settlement };
    const setlOn = (key) => cfg[key] !== false;
    const existedOnDate = state => state && (!state.createdAt || this.chatManager.getEffectiveToday(new Date(state.createdAt)) <= yesterdayDate);

    // 步骤 1: 保存昨日对话摘要（从快照生成 — live 历史已切今天，不能读；晚间草稿已覆盖时秒过）
    if (setlOn('dailySummary') && await this._beginRolloverStep('dailySummary')) {
      try {
        let draft = null;
        try {
          draft = JSON.parse((await this.fm.readFile(DRAFT_KEY)) || 'null');
        } catch (_) {}
        const summary = await this.chatManager.saveDailySummary(this._settlementLlm, yesterdayHistory, yesterdayDate, { draft });
        this._onDailySummarySaved(summary);
        await this._updateRolloverStep('dailySummary', 'done', null, summary?.mode === 'fallback' ? '已保存对话全文' : null);
      } catch (e) {
        console.error('[DayRollover] 摘要失败:', e.message);
        await this._updateRolloverStep('dailySummary', 'error', e.message);
      }
    }

    // 步骤 2: 数据完整性检查
    if (setlOn('integrityCheck') && await this._beginRolloverStep('integrityCheck')) {
      if (yesterdayHistory.length > 0) {
        try {
          await this._dataIntegrityCheck(yesterdayDate, yesterdayHistory);
          await this._updateRolloverStep('integrityCheck', 'done');
        } catch (e) {
          console.error('[DayRollover] 数据检查失败:', e.message);
          await this._updateRolloverStep('integrityCheck', 'error', e.message);
        }
      } else {
        await this._updateRolloverStep('integrityCheck', 'done');
      }
    }

    // 步骤 3.5: 保存昨日打卡报告
    if (setlOn('habitReport') && await this._beginRolloverStep('habitReport')) {
      try {
        const habitReport = await this.habitManager.generateDailyReport(yesterdayDate);
        await this.fm.writeFile(`habits/${yesterdayDate}.md`, habitReport);
        await this._updateRolloverStep('habitReport', 'done');
      } catch (e) {
        console.error('[DayRollover] 打卡报告失败:', e.message);
        await this._updateRolloverStep('habitReport', 'error', e.message);
      }
    }

    // 步骤 3.7: 宠物状态结算（v3.23.0）— 跨天衰减/生病判定（纯 JS 无 LLM）+ 生病/出走即时通知
    const hasPet = (setlOn('petTick') || setlOn('petVoice') || setlOn('petSpecials')) && existedOnDate(await this.petManager.getState());
    if (hasPet && setlOn('petTick') && await this._beginRolloverStep('petTick')) {
      try {
        const petResult = await this._stepTimeout(this.petManager.tickDaily(yesterdayDate), 10000, '宠物结算');
        if (petResult.changed) {
          const run = this._settlementRun;
          const useModel = !run || (run.canCallModel && run.modelConfigured && run.deadline - Date.now() > 260000);
          await this._handlePetTickEvents(yesterdayDate, petResult, { useModel });
        }
        await this._updateRolloverStep('petTick', 'done');
      } catch (e) {
        console.error('[DayRollover] 宠物结算失败:', e.message);
        await this._updateRolloverStep('petTick', 'error', e.message);
      }
    }

    // 步骤 3.8: 宠物心声与性格（v3.25.0）— LLM 生成今日心声 + 合并更新性格档案（失败静默跳过，宁缺毋滥）
    if (hasPet && setlOn('petVoice') && await this._beginRolloverStep('petVoice')) {
      try {
        let voiceOk;
        try {
          voiceOk = await this._stepTimeout(this._generatePetVoice(yesterdayDate), 120000, '宠物心声');
        } catch (e1) {
          console.warn('[DayRollover] 宠物心声首次失败，10s 后重试:', e1.message);
          await new Promise((r) => setTimeout(r, 10000));
          voiceOk = await this._stepTimeout(this._generatePetVoice(yesterdayDate), 120000, '宠物心声');
        }
        if (!voiceOk) {
          await this._updateRolloverStep('petVoice', 'done', null, 'LLM 未返回有效内容，已跳过');
        } else {
          await this._updateRolloverStep('petVoice', 'done');
        }
      } catch (e) {
        console.error('[DayRollover] 宠物心声失败（跳过）:', e.message);
        await this._updateRolloverStep('petVoice', 'error', e.message);
      }
    }

    // 步骤 3.9: 宠物每日特供（v3.26.0）— LLM 结合近期对话生成 1-2 个当日限定道具上架商店（失败静默跳过）
    if (hasPet && setlOn('petSpecials') && await this._beginRolloverStep('petSpecials')) {
      try {
        let specialsOk;
        try {
          specialsOk = await this._stepTimeout(this._generatePetSpecials(yesterdayDate), 120000, '宠物特供');
        } catch (e1) {
          console.warn('[DayRollover] 每日特供首次失败，10s 后重试:', e1.message);
          await new Promise((r) => setTimeout(r, 10000));
          specialsOk = await this._stepTimeout(this._generatePetSpecials(yesterdayDate), 120000, '宠物特供');
        }
        if (!specialsOk) {
          await this._updateRolloverStep('petSpecials', 'done', null, 'LLM 未返回有效内容，已跳过');
        } else {
          await this._updateRolloverStep('petSpecials', 'done');
        }
      } catch (e) {
        console.error('[DayRollover] 每日特供失败（跳过）:', e.message);
        await this._updateRolloverStep('petSpecials', 'error', e.message);
      }
    }

    // 步骤 3.10: 修仙结算（v3.27.0）— 伤势倒计时/断签 reconciliation/道心/心魔（纯 JS 无 LLM）+ 心魔爆发通知
    const hasCult = (setlOn('cultTick') || setlOn('cultLife') || setlOn('cultMood')) && existedOnDate(await this.cultManager.getState());
    if (hasCult && setlOn('cultTick') && await this._beginRolloverStep('cultTick')) {
      try {
        // 昨日习惯遵守情况（道心/心魔结算依据）
        let habitInfo = { hasHabits: false, checkinCount: 0, allDone: false };
        try {
          const habits = await this.habitManager.getHabits();
          if (habits.length > 0) {
            const checkins = JSON.parse((await this.fm.readFile('.meta/habit-checkins.json')) || '[]');
            const done = new Set(checkins.filter(c => c.date === yesterdayDate).map(c => c.habitId));
            habitInfo = { hasHabits: true, checkinCount: done.size, allDone: done.size >= habits.length };
          }
        } catch (_) { /* 习惯数据缺失则不奖不罚 */ }
        const cultResult = await this._stepTimeout(this.cultManager.tickDaily(yesterdayDate, habitInfo), 10000, '修仙结算');
        if (cultResult.demonBursted) {
          await this.notificationManager.schedule({
            title: '🔥 心魔爆发',
            message: '道心失守，心魔吞噬修为…坚持两天全达标或服清心丹化解。',
            delayMinutes: 0,
            type: 'custom'
          });
        }
        await this._updateRolloverStep('cultTick', 'done');
      } catch (e) {
        console.error('[DayRollover] 修仙结算失败:', e.message);
        await this._updateRolloverStep('cultTick', 'error', e.message);
      }
    }

    // 步骤 3.11: 本世生平续写（v3.28.0；v3.30.0 改小说连载制）— LLM 结合昨日聊天摘要与修行日志合并更新 cultivation/life-N.md（失败静默跳过）
    if (hasCult && setlOn('cultLife') && await this._beginRolloverStep('cultLife')) {
      try {
        const lifeOk = await this._stepTimeout(this._generateCultLife(yesterdayDate), 120000, '生平续写');
        await this._updateRolloverStep('cultLife', 'done', null, lifeOk ? undefined : 'LLM 未返回有效内容，已跳过');
      } catch (e) {
        console.error('[DayRollover] 生平续写失败（跳过）:', e.message);
        await this._updateRolloverStep('cultLife', 'error', e.message);
      }
    }

    // 步骤 3.12: 心境裁定（v3.30.0）— LLM 读昨日聊天摘要裁定心境事件 → 道心/心魔/修为微调（失败静默跳过）
    // v3.30.1：LLM 只产出事件、套用收口在步骤内（_stepTimeout 超时后旧调用仍在后台跑，解耦后重试无副作用）；
    //          超时 90s→150s + 失败 10s 后重试一次（对齐习惯刷新模式；结算链末端 LLM 密集易撞限流）
    if (hasCult && setlOn('cultMood') && await this._beginRolloverStep('cultMood')) {
      try {
        let events = null;
        try {
          events = await this._stepTimeout(this._generateMoodEvents(yesterdayDate), 150000, '心境裁定');
        } catch (e1) {
          console.warn('[DayRollover] 心境裁定首次失败，10s 后重试:', e1.message);
          await new Promise((r) => setTimeout(r, 10000));
          events = await this._stepTimeout(this._generateMoodEvents(yesterdayDate), 150000, '心境裁定');
        }
        const mood = events ? await this.cultManager.applyMoodEvents(events, yesterdayDate, 'settlement') : null;
        if (mood && (mood.applied.length > 0 || mood.demonBursted)) {
          await this.notificationManager.schedule({
            title: '🎭 心境裁定',
            message: `${mood.summary}${mood.demonBursted ? ' 心魔爆发，修为倒退！' : ''}`,
            delayMinutes: 0,
            type: 'custom'
          });
        }
        await this._updateRolloverStep('cultMood', 'done', null, mood && mood.applied.length > 0 ? undefined : '昨日心境平稳或无聊天内容');
      } catch (e) {
        console.error('[DayRollover] 心境裁定失败（跳过）:', e.message);
        await this._updateRolloverStep('cultMood', 'error', e.message);
      }
    }

    // 先落盘打卡和宠物等状态，再补习惯证据。周度总结可使用刚更新的档案。
    const trackHabits = setlOn('habitRefresh') && (
      this._rolloverPending.queue.steps.some(step => step.id === 'dailySummary' && step.status !== 'done')
      || (await this.fm.listFilePaths()).some(path => /^chat\/\d{4}-\d{2}-\d{2}\.md$/.test(path) && path <= `chat/${yesterdayDate}.md`));
    if (trackHabits && await this._beginRolloverStep('habitRefresh')) {
      try {
        const result = await this._settlementLearner.refreshHabits(21, yesterdayDate, {
          incremental: true,
          forceRetry: retryHabits,
          ...(this._headlessSettlement && { maxBatches: 1, timeoutMs: Math.min(180000, this._settlementRun.deadline - Date.now() - 1000) }),
          onProgress: progress => {
            if (progress.phase === 'scan') this._habitRequestTraces = [];
            if (progress.phase === 'transport') {
              this._traceSettlementRequest(progress.trace, progress.date);
              if (!this._headlessSettlement) this._recordHabitTrace(progress);
              return;
            }
            if (progress.phase !== 'waiting') {
              void this._logSettlement({ step: 'habitRefresh', phase: `habit-${progress.phase}`, recordDate: progress.date });
            }
            this._rolloverHabitProgress = progress;
            this._renderSettlementStatus();
            this._refreshHabitProgressDisplay();
          },
        });
        if (result && !result.success && !result.busy) await this._updateRolloverStep('habitRefresh', 'error', result.summary);
        else await this._updateRolloverStep('habitRefresh', result?.deferred ? 'deferred' : 'done', null, result?.summary);
      } catch (error) {
        await this._updateRolloverStep('habitRefresh', 'error', error.message);
      } finally {
        this._rolloverHabitProgress = null;
        this._refreshHabitProgressDisplay();
      }
    }

    // 步骤 4 (条件): 周度习惯总结 — 每 7 天触发一次
    if (setlOn('weeklyHabitSummary') && await this._shouldRunWeeklySummary(yesterdayDate) && await this._beginRolloverStep('weeklyHabitSummary')) {
      try {
        await this._stepTimeout(this._weeklyHabitSummary(yesterdayDate), 150000, '周度习惯总结');
        await this._updateRolloverStep('weeklyHabitSummary', 'done');
      } catch (e) {
        console.error('[DayRollover] 周度总结失败:', e.message);
        await this._updateRolloverStep('weeklyHabitSummary', 'error', e.message);
      }
    }

    // 步骤 4.5: 记忆文件自动快照（滚动保留最近 7 份，防 AI 误写丢数据）
    if (setlOn('memorySnapshot') && await this._beginRolloverStep('memorySnapshot')) {
      try {
        await this.backupManager.snapshotMemory(new Date(yesterdayDate + 'T23:59:00'));
        await this._updateRolloverStep('memorySnapshot', 'done');
      } catch (e) {
        console.error('[DayRollover] 记忆快照失败:', e.message);
        await this._updateRolloverStep('memorySnapshot', 'error', e.message);
      }
    }

    // 步骤 4.6 (条件): AI 周报 — 昨日为周日时生成上周周报（失败自动重试 1 次）
    let yesterdayDow = -1;
    try { yesterdayDow = new Date(`${yesterdayDate}T00:00:00`).getDay(); } catch (_) {}
    if (yesterdayDow === 0 && setlOn('weeklyReport') && await this._beginRolloverStep('weeklyReport')) {
      try {
        let report;
        try {
          report = await this._stepTimeout(this._generateWeeklyReport(yesterdayDate), 150000, 'AI 周报');
        } catch (e1) {
          console.warn('[DayRollover] AI 周报首次失败，10s 后重试:', e1.message);
          await new Promise((r) => setTimeout(r, 10000));
          report = await this._stepTimeout(this._generateWeeklyReport(yesterdayDate), 150000, 'AI 周报');
        }
        console.log('[DayRollover] AI 周报已生成:', report.path);
        await this._notifyWeeklyReportReady(report);
        await this._updateRolloverStep('weeklyReport', 'done');
      } catch (e) {
        console.error('[DayRollover] AI 周报失败:', e.message);
        await this._updateRolloverStep('weeklyReport', 'error', e.message);
      }
    }

    // 步骤 5: 重建索引
    if (setlOn('rebuildIndex') && await this._beginRolloverStep('rebuildIndex')) {
      try {
        await this.indexManager.rebuildIndex();
        this.onDemandLoader?.invalidateIndexCache();
        await this._updateRolloverStep('rebuildIndex', 'done');
      } catch (e) {
        console.error('[DayRollover] 重建索引失败:', e.message);
        await this._updateRolloverStep('rebuildIndex', 'error', e.message);
      }
    }

    if (setlOn('refreshReminders') && await this._beginRolloverStep('refreshReminders')) {
      try {
        await this._syncDailyReminders();
        await this._updateRolloverStep('refreshReminders', 'done');
      } catch (error) {
        await this._updateRolloverStep('refreshReminders', 'error', error.message);
      }
    }
    const dream = setlOn('autoDream') && await this.autoDream.shouldTrigger(reportDay);
    if (dream?.shouldRun && !dream.hasWeekReport && await this._beginRolloverStep('autoDream')) {
      try {
        await this._runAutoDreamSilent(reportDay, { propagate: true });
        await this._updateRolloverStep('autoDream', 'done');
      } catch (error) {
        await this._updateRolloverStep('autoDream', 'error', error.message);
      }
    }

  }

  // ===== 每日定点提醒（阶段四 · 主动陪伴）=====

  // 注册/刷新系统级每日定点提醒：晨间问候、打卡提醒两次、晚间复盘
  // 调用时机：App 启动、跨天流程末尾、提醒设置保存。文案为模板生成（零 LLM 调用，离线可用）
  async _syncDailyReminders() {
    const s = (window.QINGBAN_SETTINGS && window.QINGBAN_SETTINGS.reminders) || {};
    const t = NotificationManager.parseTime;
    const morning = t(s.morningTime) || { hour: 8, minute: 0 };
    const noon = t(s.habitNoonTime) || { hour: 12, minute: 30 };
    const habitEvening = t(s.habitEveningTime) || { hour: 20, minute: 0 };
    const evening = t(s.eveningTime) || { hour: 21, minute: 30 };

    const items = [];
    // 晨间/打卡提醒共用一次数据收集（体重 + 打卡进度 + streak）
    let morningData = null;
    const getMorningData = async () => {
      if (!morningData) morningData = await this._collectMorningData();
      return morningData;
    };
    if (s.morningEnabled !== false) {
      const data = await getMorningData();
      items.push({ key: 'morning', enabled: true, hour: morning.hour, minute: morning.minute,
        type: 'custom', title: '早安 · 今日建议', body: NotificationManager.buildMorningBrief(data) });
    }
    if (s.habitEnabled !== false) {
      const data = await getMorningData();
      const habitArgs = { doneCount: data.doneCount, totalCount: data.totalCount, maxStreak: data.maxStreak, isWeekend: data.isWeekend, seed: data.seed };
      items.push({ key: 'habitNoon', enabled: true, hour: noon.hour, minute: noon.minute, type: 'custom', title: '打卡提醒', body: NotificationManager.buildHabitReminderText({ ...habitArgs, slot: 'noon' }) });
      items.push({ key: 'habitEvening', enabled: true, hour: habitEvening.hour, minute: habitEvening.minute, type: 'custom', title: '打卡提醒', body: NotificationManager.buildHabitReminderText({ ...habitArgs, slot: 'evening' }) });
    }
    if (s.eveningEnabled !== false) {
      items.push({ key: 'evening', enabled: true, hour: evening.hour, minute: evening.minute, type: 'custom', title: '晚间复盘', body: NotificationManager.buildEveningReviewText() });
    }
    return this.notificationManager.syncDailyReminders(items);
  }

  // 收集晨间问候文案数据：昨日体重（含较前值变化）+ 昨日打卡次数 + 习惯概览（供通知文案动态分支）
  async _collectMorningData() {
    try {
      const today = this.chatManager.getEffectiveToday();
      const yesterday = StatsManager._shiftDate(today, -1);
      const { weights } = await this.statsManager.getDailyStats();
      const upTo = weights.filter((w) => w.date <= yesterday);
      const yw = upTo.length ? upTo[upTo.length - 1] : null;
      const pw = upTo.length > 1 ? upTo[upTo.length - 2] : null;
      let checkins = [];
      try {
        checkins = JSON.parse((await this.fm.readFile('.meta/habit-checkins.json')) || '[]');
      } catch (_) { /* 打卡数据损坏时按 0 次 */ }
      const yesterdayCheckins = checkins.filter((c) => c.date === yesterday).length;
      let overview = { doneCount: 0, totalCount: 0, maxStreak: 0 };
      try {
        overview = await this.habitManager.getHabitOverview();
      } catch (_) { /* 习惯数据异常时按无习惯处理 */ }
      return {
        yesterdayWeight: yw ? yw.weight : null,
        prevWeight: pw ? pw.weight : null,
        yesterdayCheckins,
        ...overview,
        isWeekend: this._isWeekendDate(today),
        seed: today
      };
    } catch (e) {
      console.warn('[App] 晨间数据收集失败:', e.message);
      return {};
    }
  }

  // 周六/周日判定（'YYYY-MM-DD'，解析失败按工作日）
  _isWeekendDate(dateStr) {
    try {
      const dow = new Date(`${dateStr}T00:00:00`).getDay();
      return dow === 0 || dow === 6;
    } catch (_) {
      return false;
    }
  }

  // Auto Dream 静默自动触发（每天最多检查一次；本周已有周报则跳过）
  async _runAutoDreamSilent(todayStr, { propagate = false } = {}) {
    try {
      const raw = await this.fm.readFile('.meta/autodream.json');
      const log = raw ? JSON.parse(raw) : {};
      if (log.lastRun === todayStr) return;

      const st = await this.autoDream.shouldTrigger(todayStr);
      if (!st.shouldRun || st.hasWeekReport) return;

      const dream = this._settlementRun ? new AutoDream(this.fm, this._settlementLlm, this.onDemandLoader) : this.autoDream;
      await this._stepTimeout(dream.run(todayStr), 600000, 'Auto Dream');
      this.onDemandLoader.invalidateIndexCache();
      await this.fm.writeFile('.meta/autodream.json', JSON.stringify({ lastRun: todayStr, updatedAt: new Date().toISOString() }));
      if (!this._headlessSettlement) {
        this._showNotificationBanner({ type: 'custom', title: 'Auto Dream 完成', message: '周报/月报/模式洞察已更新，可在功能菜单查看' });
        await this.renderFileTree();
      }
    } catch (e) {
      if (propagate) throw e;
      console.warn('[AutoDream] 自动触发失败:', e.message);
    }
  }

  // ===== 提醒设置面板 =====

  showReminders() {
    const s = (window.QINGBAN_SETTINGS && window.QINGBAN_SETTINGS.reminders) || {};
    document.getElementById('remMorningEnabled').checked = s.morningEnabled !== false;
    document.getElementById('remMorningTime').value = s.morningTime || '08:00';
    document.getElementById('remHabitEnabled').checked = s.habitEnabled !== false;
    document.getElementById('remHabitNoonTime').value = s.habitNoonTime || '12:30';
    document.getElementById('remHabitEveningTime').value = s.habitEveningTime || '20:00';
    document.getElementById('remEveningEnabled').checked = s.eveningEnabled !== false;
    document.getElementById('remEveningTime').value = s.eveningTime || '21:30';
    document.getElementById('remindersOverlay').style.display = 'flex';
  }

  async _saveReminders() {
    const reminders = {
      morningEnabled: document.getElementById('remMorningEnabled').checked,
      morningTime: document.getElementById('remMorningTime').value || '08:00',
      habitEnabled: document.getElementById('remHabitEnabled').checked,
      habitNoonTime: document.getElementById('remHabitNoonTime').value || '12:30',
      habitEveningTime: document.getElementById('remHabitEveningTime').value || '20:00',
      eveningEnabled: document.getElementById('remEveningEnabled').checked,
      eveningTime: document.getElementById('remEveningTime').value || '21:30'
    };
    const anyEnabled = reminders.morningEnabled || reminders.habitEnabled || reminders.eveningEnabled;

    window.QINGBAN_SETTINGS.reminders = reminders;
    saveSettings(window.QINGBAN_SETTINGS);

    if (anyEnabled) {
      // 首次开启提醒时请求系统通知权限（原生 LocalNotifications / Web Notification 双轨）
      const perm = await this.notificationManager.requestPermission();
      if (perm === 'denied') {
        this.showToast('通知权限被拒绝', '提醒可能无法弹出，请在系统设置中允许通知', 'error');
      }
    }

    await this._syncDailyReminders();
    document.getElementById('remindersOverlay').style.display = 'none';
    this.showToast('提醒设置已保存', anyEnabled ? '系统级每日提醒已更新' : '已关闭全部提醒', 'success');
  }

  // ===== 每日结算设置面板 =====
  // 配置项 key → checkbox id 映射（与 index.html settlementOverlay 一一对应）
  static get SETTLEMENT_KEYS() {
    return [
      ['dailySummary', 'setlDailySummary'],
      ['integrityCheck', 'setlIntegrityCheck'],
      ['habitRefresh', 'setlHabitRefresh'],
      ['habitReport', 'setlHabitReport'],
      ['weeklyHabitSummary', 'setlWeeklyHabitSummary'],
      ['memorySnapshot', 'setlMemorySnapshot'],
      ['weeklyReport', 'setlWeeklyReport'],
      ['rebuildIndex', 'setlRebuildIndex'],
      ['refreshReminders', 'setlRefreshReminders'],
      ['autoDream', 'setlAutoDream'],
      ['petTick', 'setlPetTick'],
      ['petVoice', 'setlPetVoice'],
      ['petSpecials', 'setlPetSpecials'],
      ['cultTick', 'setlCultTick'],
      ['cultFortune', 'setlCultFortune'],
      ['cultLife', 'setlCultLife'],
      ['cultMood', 'setlCultMood']
    ];
  }

  showSettlement() {
    const s = (window.QINGBAN_SETTINGS && window.QINGBAN_SETTINGS.settlement) || {};
    for (const [key, id] of App.SETTLEMENT_KEYS) {
      const el = document.getElementById(id);
      if (el) el.checked = s[key] !== false;
    }
    document.getElementById('settlementOverlay').style.display = 'flex';
    const native = window.Capacitor?.Plugins?.NightlySettlement;
    document.getElementById('setlNightlyRow').hidden = !native;
    document.getElementById('setlNightly').checked = s.nightly !== false;
    void this._showSettlementSchedule();
  }

  _saveSettlement() {
    const settlement = {};
    for (const [key, id] of App.SETTLEMENT_KEYS) {
      const el = document.getElementById(id);
      settlement[key] = !!(el && el.checked);
    }
    settlement.nightly = document.getElementById('setlNightly').checked;
    const enabledCount = App.SETTLEMENT_KEYS.filter(([key]) => settlement[key]).length;

    window.QINGBAN_SETTINGS.settlement = settlement;
    saveSettings(window.QINGBAN_SETTINGS);
    void this._syncNightlySettlement();
    void this._checkDayRollover({ retry: true });

    document.getElementById('settlementOverlay').style.display = 'none';
    this.showToast('结算设置已保存', `已启用 ${enabledCount}/${App.SETTLEMENT_KEYS.length} 个步骤，下次跨天结算生效`, 'success');
  }

  _resetSettlement() {
    if (!confirm('确定恢复结算设置到默认（全部启用）吗？')) return;
    if (window.QINGBAN_SETTINGS) {
      delete window.QINGBAN_SETTINGS.settlement;
      saveSettings(window.QINGBAN_SETTINGS);
    }
    this.showSettlement();
    void this._syncNightlySettlement();
  }

  async _syncNightlySettlement() {
    try {
      const settlement = window.QINGBAN_SETTINGS?.settlement;
      await window.Capacitor?.Plugins?.NightlySettlement?.configure({
        enabled: settlement?.nightly !== false && SETTLEMENT_STEP_IDS.some(key => settlement?.[key] !== false),
      });
    } catch (_) {}
  }

  async _showSettlementSchedule() {
    const el = document.getElementById('settlementSchedule');
    try {
      const status = await window.Capacitor?.Plugins?.NightlySettlement?.getStatus();
      const last = status?.events?.filter(event => ['worker-start', 'worker-stop'].includes(event.phase)).at(-1);
      el.textContent = [
        status?.next ? '下次计划 ' + new Date(status.next).toLocaleString() : '暂无系统计划',
        last ? '最近后台运行 ' + new Date(last.at).toLocaleString() + ' · '
          + (last.phase === 'worker-start' ? '已启动，尚无结束记录' : settlementReasonText(last.reason)) : '未记录到后台启动',
      ].join('\n');
    } catch (_) { el.textContent = '暂时无法读取系统计划'; }
  }

  async _updateSettlementDiagnostics() {
    const output = document.getElementById('settlementDiagnosticText');
    const day = this._settlementDetailDay();
    try {
      const native = await window.Capacitor?.Plugins?.NightlySettlement?.getStatus();
      const events = (await this.settlementStore.diagnostics()).concat(native?.events || []);
      const phaseLabels = {
        registered: '注册计划', 'worker-start': '系统任务启动', 'worker-stop': '系统任务结束',
        'worker-page': '后台页面已启动', 'worker-storage': '后台已打开本地数据',
        'run-start': '开始结算', 'run-end': '结束结算', 'step-start': '开始执行', 'step-end': '结束步骤',
        request: '发起模型请求', sent: '已发送', headers: '收到响应头', bytes: '收到数据',
        reasoning: '收到推理', content: '收到正文', 'response-end': '收到完整回复',
        timeout: '请求超时', 'request-error': '请求失败',
        ...Object.fromEntries(Object.entries(HABIT_PROGRESS_STAGES).map(([key, label]) => [`habit-${key}`, label])),
      };
      const cutoff = Date.now() - 7 * 86400000;
      const format = at => new Date(at).toLocaleString();
      const lastDue = native?.events?.filter(event => event.phase === 'registered' && event.due <= Date.now()).at(-1)?.due;
      output.textContent = [
        native?.next ? '下次计划 ' + format(native.next) : '',
        lastDue && !native.events.some(event => event.phase === 'worker-start' && event.due === lastDue)
          ? format(lastDue) + ' 的系统计划还没有启动记录' : '',
        day?.date ? [
          '查看结算日期 ' + day.date,
          ...day.queue.steps.filter(step => step.status !== 'done').map(step => '待补 ' + step.label),
        ].join('\n') : '',
        ...events.filter(event => event.at >= cutoff).sort((a, b) => a.at - b.at).map(event => [
          format(event.at), event.date, { android: 'Android 后台', foreground: '打开补跑', manual: '手动补跑' }[event.source],
          SETTLEMENT_STEP_LABELS[event.step], phaseLabels[event.phase], settlementReasonText(event.reason),
          event.recordDate && event.recordDate !== event.date ? '处理记录 ' + event.recordDate : '',
          event.due ? '计划 ' + format(event.due) : '', event.attempt > 0 ? '尝试 ' + event.attempt : '',
          event.elapsed != null ? (event.elapsed / 1000).toFixed(1) + ' 秒' : '',
          event.http ? 'HTTP ' + event.http : '', event.requestId ? '请求 ID ' + event.requestId : '',
        ].filter(Boolean).join(' · ')),
      ].filter(Boolean).join('\n') || '暂无调试记录';
      return output.textContent;
    } catch (_) {
      output.textContent = '暂时无法读取结算记录';
      return output.textContent;
    }
  }

  async _viewLastSettlement({ yesterday = false } = {}) {
    this._adoptSettlementLedger(await this.settlementStore.load());
    document.getElementById('settlementOverlay').style.display = 'none';
    this._openRolloverDetail({ yesterday });
  }

  async _copySettlementDiagnostics() {
    const text = document.getElementById('settlementDiagnosticText').textContent;
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const field = document.createElement('textarea');
      field.value = text;
      field.style.cssText = 'position:fixed;opacity:0;';
      document.body.appendChild(field);
      field.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch (_) {} finally { field.remove(); }
      if (!copied) {
        this.showToast('无法复制', '可长按调试摘要手动复制', 'info');
        return;
      }
    }
    this.showToast('调试摘要已复制', '', 'success');
  }

  // 检查是否需要执行周度总结（每 7 天一次）
  async _shouldRunWeeklySummary(day) {
    const allFiles = await this.fm.listFiles();
    const targetPath = this._weeklyHabitPath(day);
    // 找已有的周度总结文件
    const weeklyFiles = allFiles
      .filter(f => f.path.startsWith('insights/weekly-habits-') && f.path <= targetPath)
      .map(f => f.path)
      .sort()
      .reverse();

    if (weeklyFiles.length === 0) {
      // 没有历史总结 → 检查是否有至少 7 天的对话摘要
      const chatFiles = allFiles.filter(f => f.path.startsWith('chat/') && f.path.endsWith('.md') && f.path <= `chat/${day}.md`);
      return chatFiles.length >= 7;
    }

    // 解析上次总结的日期
    const lastFile = weeklyFiles[0];
    if (lastFile === targetPath) return false;
    const match = lastFile.match(/weekly-habits-(\d{4}-\d{2})/);
    if (!match) return false;

    // 计算距今天数
    const [year, week] = match[1].split('-');
    const lastDate = new Date(parseInt(year), 0, 1 + (parseInt(week) - 1) * 7);
    const today = new Date(day + 'T12:00:00');
    const daysDiff = Math.floor((today - lastDate) / 86400000);

    return daysDiff >= 7;
  }

  _weeklyHabitPath(day) {
    const now = new Date(day + 'T12:00:00');
    const yearStart = new Date(now.getFullYear(), 0, 1);
    const week = Math.ceil(((now - yearStart) / 86400000 + yearStart.getDay() + 1) / 7);
    return `insights/weekly-habits-${now.getFullYear()}-${String(week).padStart(2, '0')}.md`;
  }

  // 周度习惯总结：读取近 30 天对话摘要，合并分析，去重精简
  async _weeklyHabitSummary(day) {
    const allFiles = await this.fm.listFiles();

    // 收集近 30 天的对话摘要
    const cutoff = new Date(day + 'T12:00:00');
    cutoff.setDate(cutoff.getDate() - 30);
    const cutoffStr = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;

    const chatFiles = allFiles
      .filter(f => f.path.startsWith('chat/') && f.path.endsWith('.md'))
      .filter(f => {
        const dateMatch = f.path.match(/(\d{4}-\d{2}-\d{2})/);
        return dateMatch && dateMatch[1] >= cutoffStr && dateMatch[1] <= day;
      })
      .sort((a, b) => a.path.localeCompare(b.path));

    if (chatFiles.length === 0) {
      console.log('[周度总结] 没有对话摘要可分析');
      return;
    }

    // 读取所有摘要内容
    const summaries = [];
    for (const f of chatFiles) {
      const content = await this.fm.readFile(f.path);
      if (content && content.trim()) {
        const dateMatch = f.path.match(/(\d{4}-\d{2}-\d{2})/);
        summaries.push(`### ${dateMatch ? dateMatch[1] : f.path}\n${content}`);
      }
    }

    if (summaries.length === 0) return;

    // 读取现有的 learned-habits.md
    const currentHabits = activeHabitContext(await this.fm.readFile(LEARNED_HABITS_PATH), day);

    // 读取上次的周度总结（如果有）
    const path = this._weeklyHabitPath(day);
    const prevWeeklyFiles = allFiles.filter(f => f.path.startsWith('insights/weekly-habits-') && f.path < path)
      .sort((a, b) => b.path.localeCompare(a.path));
    const prevWeekly = prevWeeklyFiles.length > 0
      ? await this.fm.readFile(prevWeeklyFiles[0].path)
      : '';

    const weekLabel = path.slice('insights/weekly-habits-'.length, -3);

    const prompt = `你是轻伴的习惯分析助手。请分析以下近 30 天的每日对话摘要，生成一份周度习惯总结。

## 当前已知的用户习惯
${currentHabits}

## 上次周度总结
${prevWeekly || '（首次总结）'}

## 近 30 天的每日对话摘要
${summaries.join('\n\n---\n\n')}

## 任务
1. 从这些摘要中提取用户的习惯模式（饮食、运动、作息、情绪等）
2. 与"上次周度总结"对比，标注新增/变化/消失的习惯
3. 去重：相同的习惯只保留一条，合并多次观察
4. 精简：删除一次性事件和不重要的细节，只保留稳定的习惯模式
5. 如果某些习惯已经消失（连续多天未出现），标注为"可能已改变"

## 输出格式
\`\`\`markdown
# 周度习惯总结（${weekLabel}）

> 分析周期：${chatFiles[0].path.match(/\d{4}-\d{2}-\d{2}/)?.[0] || '?'} ~ ${chatFiles[chatFiles.length - 1].path.match(/\d{4}-\d{2}-\d{2}/)?.[0] || '?'}
> 基于摘要数：${summaries.length} 篇

## 饮食习惯
- [稳定] xxx
- [新增] xxx
- [可能已改变] xxx

## 运动习惯
...

## 作息规律
...

## 情绪与压力
...

## 本周变化总结
- 与上周相比的主要变化...

## 建议
- 基于习惯分析给出的 2-3 条建议
\`\`\`

注意：只保留稳定的习惯模式（出现 2 次以上），一次性事件不要写入。`;

    try {
      const result = await (this._settlementRun ? this._settlementLlm : this.llm).chat(
        [{ role: 'user', content: prompt }],
        null,
        { currentDate: this.chatManager._getToday() }
      );

      const content = result.content || '【周度总结生成失败】';
      const outputPath = `insights/weekly-habits-${weekLabel}.md`;
      await this.fm.writeFile(outputPath, content);
      console.log(`[周度总结] 已生成 ${outputPath}`);

    } catch (e) {
      console.error('[周度总结] LLM 调用失败:', e.message);
      throw e;
    }
  }

  // 判定是否为图片识别消息（满足任一条件即返回 true）
  _isPhotoMessage(msg) {
    if (msg.role !== 'user') return false;
    if (msg._hasPhoto) return true;
    if (typeof msg.content === 'string' && msg.content.includes('[图片已识别]')) return true;
    if (Array.isArray(msg._displayPhotos) && msg._displayPhotos.length > 0) return true;
    return false;
  }

  // 智能过滤对话文本：保留所有 user 消息全文 + 图片识别消息对应的 AI 回复，跳过文字聊天的 AI 回复
  _buildFilteredConversationText(history) {
    let lastUserIsPhoto = false;
    const parts = [];
    let userMessageCount = 0;
    let keptAiReplyCount = 0;
    let skippedAiReplyCount = 0;

    for (const msg of history) {
      if (msg.role === 'user') {
        const text = typeof msg.content === 'string'
          ? msg.content
          : (Array.isArray(msg.content) ? msg.content.find(c => c.type === 'text')?.text || '[图片消息]' : '');
        parts.push(`用户: ${text}`);
        userMessageCount++;
        lastUserIsPhoto = this._isPhotoMessage(msg);
      } else if (msg.role === 'assistant') {
        const content = typeof msg.content === 'string' ? msg.content : '';
        if (lastUserIsPhoto && content) {
          parts.push(`轻伴: ${content}`);
          keptAiReplyCount++;
        } else {
          skippedAiReplyCount++;
        }
      }
    }

    return {
      text: parts.join('\n'),
      userMessageCount,
      keptAiReplyCount,
      skippedAiReplyCount
    };
  }

  // 数据完整性检查：审查昨天对话，补充遗漏的饮食记录/体重/过敏/偏好等
  async _dataIntegrityCheck(date, history) {
    const marker = '.meta/settlement-audits.json';
    if ((JSON.parse((await this.fm.readFile(marker)) || '[]')).includes(date)) return;
    // 先检查昨天的饮食记录文件是否存在 — 按需加载或直读
    const dietPath = `diet/${date}.md`;
    let existingDiet;
    if (window.QINGBAN_SETTINGS?.onDemandLoad !== false && this.onDemandLoader) {
      const result = await this.onDemandLoader.loadForSummary({
        taskType: 'integrity_check',
        currentDate: date,
        exactDate: date
      });
      const dietFile = result.files.find(f => f.path === dietPath);
      existingDiet = dietFile ? dietFile.content : null;
    } else {
      existingDiet = await this.fm.readFile(dietPath);
    }

    // 智能过滤对话文本：保留所有 user 消息 + 图片识别的 AI 回复，跳过文字聊天的 AI 回复
    const filterResult = this._buildFilteredConversationText(history);
    const conversationText = filterResult.text;

    console.log('[数据检查] 智能过滤:', {
      date,
      userMessageCount: filterResult.userMessageCount,
      keptAiReplyCount: filterResult.keptAiReplyCount,
      skippedAiReplyCount: filterResult.skippedAiReplyCount
    });

    if (!conversationText.trim()) return;

    // 构建审查 prompt
    const currentDiet = existingDiet || '(无)';
    const currentMetrics = await this.fm.readFile('BODY_METRICS.md') || '(无)';
    const currentAllergies = await this.fm.readFile('rules/allergies.md') || '(无)';
    const currentFoodTypes = await this.fm.readFile('rules/food-types.md') || '(无)';
    const currentExercise = await this.fm.readFile('rules/exercise.md') || '(无)';

    const prompt = `请审查以下昨天的对话记录，检查是否有应该记录但遗漏的数据。

## 昨天日期
${date}

## 昨天对话
${conversationText}

## 当前已有的文件内容

### diet/${date}.md（饮食记录）
${currentDiet}

### BODY_METRICS.md（身体指标）
${currentMetrics}

### rules/allergies.md（过敏忌口）
${currentAllergies}

### rules/food-types.md（食物种类）
${currentFoodTypes}

### rules/exercise.md（运动情况）
${currentExercise}

## 检查任务
请检查对话中是否提到了以下信息但尚未记录到对应文件中：
1. **饮食记录**：用户提到吃了什么/喝了什么，但 diet/${date}.md 里没有 → 需要补充
2. **体重数据**：用户提到体重数字，但 BODY_METRICS.md 里没有这一天记录 → 需要更新
3. **过敏/忌口**：用户提到新的过敏或忌口，但 allergies.md 里没有 → 需要更新
4. **运动情况**：用户提到运动/能力/限制，但 exercise.md 里没有 → 需要更新
5. **食物种类**：对话中出现新食物（尤其图片识别结果），但 food-types.md 对应分类里没有 → 需要更新

## 输出格式
请用 JSON 格式输出检查结果，列出需要更新的文件和内容：
\`\`\`json
{
  "updates": [
    {
      "file": "diet/${date}.md",
      "action": "create 或 append",
      "content": "需要写入或追加的完整内容",
      "reason": "为什么需要更新"
    }
  ]
}
\`\`\`

如果没有需要更新的内容，返回 {"updates": []}。`;

    try {
      const result = await (this._settlementRun ? this._settlementLlm : this.llm).chat(
        [{ role: 'user', content: prompt }],
        null,
        { currentDate: date }
      );

      // 解析 JSON
      const jsonMatch = result?.content?.match(/```json\s*([\s\S]*?)```/) || result?.content?.match(/\{[\s\S]*\}/);
      let updates;
      try { updates = jsonMatch && JSON.parse(jsonMatch[1] || jsonMatch[0]).updates; }
      catch (_) { throw new Error('数据检查响应格式无效'); }
      if (!Array.isArray(updates)) throw new Error('数据检查响应格式无效');

      // 执行更新
      const auditPaths = ['diet/' + date + '.md', 'BODY_METRICS.md', 'rules/allergies.md', 'rules/food-types.md', 'rules/exercise.md'];
      await this.fm.updateFiles([marker, ...auditPaths], current => {
        const audited = JSON.parse(current[marker] || '[]');
        if (audited.includes(date)) return {};
        const writes = { [marker]: JSON.stringify([...audited, date].sort().slice(-45)) };
        for (const update of updates) {
          if (!auditPaths.includes(update?.file) || typeof update.content !== 'string' || !update.content) continue;
          const existing = writes[update.file] ?? current[update.file];
          if (update.action === 'create' && existing) continue;
          writes[update.file] = update.action === 'append' && existing ? `${existing}\n\n${update.content}` : update.content;
        }
        return writes;
      });

      console.log(`[数据检查] 完成，更新了 ${updates.length} 个文件`);
    } catch (e) {
      if (this._settlementRun) throw e;
      console.error('[数据检查] 失败:', e.message);
    }
  }

  async _refreshDailyAdvice({ online = navigator.onLine !== false, modelAvailable = true, force = false,
    deadline = Infinity } = {}) {
    if (!this.fm.db) return;
    const date = this.chatManager.getEffectiveToday();
    if (this._dailyAdviceRunning) {
      if (this._dailyAdviceRunning !== date) this._renderDailyAdvice({ date, text: BASIC_ADVICE, source: 'local', reason: 'waiting' });
      return;
    }
    this._dailyAdviceRunning = date;
    try {
      const model = this._dailyAdviceLlm ??= USE_REAL_LLM ? new SparkLLM() : new MockLLM();
      model._refreshConn?.();
      const configured = modelAvailable && (!this._isNativeEnv() || !!model.apkMode);
      const timeout = Math.min(60000, deadline - Date.now() - 5000);
      const canGenerate = online && configured && timeout >= 5000;
      const reason = !online ? 'offline' : !configured ? 'model-config' : timeout < 5000 ? 'budget' : 'waiting';
      const render = advice => this._renderDailyAdvice(advice);
      const result = await this.dailyAdvice.refresh(date, { reason, force, onUpdate: render,
        generate: canGenerate ? () => this._generateDailyAdvice(date, model, timeout) : null });
      render(result);
    } catch (error) {
      console.warn('[今日建议] 读取失败', error.name);
      this._renderDailyAdvice({ date, text: BASIC_ADVICE, source: 'local', reason: 'storage' });
    } finally {
      this._dailyAdviceRunning = null;
    }
  }

  _renderDailyAdvice(advice) {
    const card = document.getElementById('dailyAdvice');
    if (!card || advice.date !== this.chatManager.getEffectiveToday()) return;
    if (card.dataset.date !== advice.date) {
      card.dataset.date = advice.date;
      card.open = true;
    }
    const content = document.getElementById('dailyAdviceContent');
    if (content.dataset.text !== advice.text) {
      content.dataset.text = advice.text;
      content.innerHTML = this.formatMarkdown(advice.text);
      for (const block of content.querySelectorAll(':scope > p, :scope > br')) {
        const blankParagraph = !block.textContent.trim() && [...block.children].every(child => child.tagName === 'BR');
        if (block.tagName === 'BR' || blankParagraph) block.remove();
      }
    }
    const detail = advice.updating ? '正在生成 AI 建议'
      : advice.source === 'ai' ? 'AI 建议已更新' : '基础建议 · ' + (settlementReasonText(advice.reason) || '待更新');
    const status = document.getElementById('dailyAdviceStatus');
    if (status.textContent !== detail) status.textContent = detail;
    document.getElementById('retryDailyAdvice').hidden = advice.updating || advice.source === 'ai';
    card.hidden = localStorage.getItem(DAILY_ADVICE_SEEN_KEY) === advice.date && this._revealedAdviceDate !== advice.date;
  }

  _openDailyAdvice() {
    this._closeHealthPage(false);
    const card = document.getElementById('dailyAdvice');
    this._revealedAdviceDate = this.chatManager.getEffectiveToday();
    if (card.dataset.date === this._revealedAdviceDate) card.hidden = false;
    card.open = true;
    void this._refreshDailyAdvice();
  }

  async _generateDailyAdvice(date, model, timeout) {
    const yesterday = moveDate(date, -1);
    const [chat, diet, exercise, profile, habitArchive, exerciseRules] = await Promise.all([
      'chat/' + yesterday + '.md', 'diet/' + yesterday + '.md', 'exercise/' + yesterday + '.md',
      'PROFILE.md', LEARNED_HABITS_PATH, 'rules/exercise.md',
    ].map(path => this.fm.readFile(path)));
    const yesterdayHistory = this._rolloverYesterday?.date === yesterday ? this._rolloverYesterday.history || [] : [];
    const history = dailyMessages(yesterdayHistory).slice(-8)
      .map(message => (message.role === 'user' ? '用户：' : '轻伴：') + message.content.slice(0, 200)).join('\n');
    const prompt = [
      '为轻伴生成 ' + date + ' 的今日建议。用中文给出 2–3 条今天能做的小行动，加起来不超过 250 字。',
      '可先用一句概括昨天已明确记录的情况。没有记录就省略回顾，别把计划、建议或推测当事实。考虑档案里的限制。',
      '只写建议正文，用列表呈现行动。不要诊断、不要给药物或补剂剂量，不需要追问或调用工具。',
      this._isWeekendDate(date) ? '今天是周末，可以提一项轻松的小计划。' : '',
      '档案\n' + (profile?.slice(0, 1200) || ''),
      '习惯\n' + activeHabitContext(habitArchive, date).slice(0, 1200),
      '昨天对话或摘要\n' + (chat || history).slice(0, 1800),
      '昨天饮食和运动\n' + (diet?.slice(0, 2000) || '') + '\n' + (exercise?.slice(0, 1200) || ''),
      '运动约束\n' + (exerciseRules?.slice(0, 1200) || ''),
    ].filter(Boolean).join('\n\n');
    const result = await model.chat([{ role: 'user', content: prompt }], null, {
      currentDate: date, requestTimeoutMs: timeout, maxOutputTokens: 4096, retries: 0,
    });
    return result?.content;
  }

  // ===== 主题切换 =====
  // v3.8.0: 按 design/ui-proposals.html 三方案新增 fresh/glass/paper 三主题（纯视觉层，与原三主题并存）
  static THEMES = ['dark', 'light', 'warm', 'fresh', 'glass', 'paper'];
  static THEME_LABELS = {
    dark: '深色科技', light: '浅色清新', warm: '暖调米黄',
    fresh: '清新轻暖', glass: '暗色玻璃', paper: '暖纸手账'
  };

  initTheme() {
    const saved = localStorage.getItem('qingban-theme');
    const upgraded = localStorage.getItem(THEME_UPGRADE_KEY) === '1';
    this.setTheme(upgraded && App.THEMES.includes(saved) ? saved : 'fresh');
    if (!upgraded) localStorage.setItem(THEME_UPGRADE_KEY, '1');
  }

  // ===== 字体大小 =====
  initFontScale() {
    const saved = parseFloat(localStorage.getItem('qingban-font-scale')) || 1;
    this.setFontScale(saved);
  }

  setFontScale(scale) {
    document.documentElement.style.setProperty('--font-scale', scale);
    localStorage.setItem('qingban-font-scale', String(scale));
    this.currentFontScale = scale;
    // 更新按钮显示
    const btn = document.getElementById('fontBtn');
    if (btn) {
      const labels = { 0.85: 'A⁻', 1: 'A', 1.15: 'A⁺', 1.3: 'A⁺⁺' };
      btn.textContent = labels[scale] || 'A';
      btn.title = `字体大小: ${this._fontScaleLabel(scale)}（点击调整）`;
    }
    // 更新选中状态
    document.querySelectorAll('.font-size-opt').forEach(opt => {
      opt.classList.toggle('active', parseFloat(opt.dataset.scale) === scale);
    });
  }

  _fontScaleLabel(scale) {
    if (scale <= 0.85) return '小';
    if (scale <= 1) return '标准';
    if (scale <= 1.15) return '大';
    return '特大';
  }

  toggleFontPopover() {
    const popover = document.getElementById('fontPopover');
    popover.classList.toggle('show');
  }

  setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('qingban-theme', theme);
    this.currentTheme = theme;
    const themeColor = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor);
    // 更新按钮 tooltip
    const btn = document.getElementById('themeBtn');
    if (btn) btn.title = `主题: ${App.THEME_LABELS[theme]}（点击切换）`;
  }

  cycleTheme() {
    const idx = App.THEMES.indexOf(this.currentTheme || 'fresh');
    const next = App.THEMES[(idx + 1) % App.THEMES.length];
    this.setTheme(next);
    this.showToast('已切换主题', App.THEME_LABELS[next], 'info');
  }

  // ===== 事件绑定 =====
  bindEvents() {
    // 发送消息
    const input = document.getElementById('messageInput');
    const sendBtn = document.getElementById('sendBtn');

    // 中文输入法（IME）状态追踪
    let isComposing = false;
    input.addEventListener('compositionstart', () => { isComposing = true; });
    input.addEventListener('compositionend', () => {
      isComposing = false;
    });

    sendBtn.addEventListener('click', () => this.sendMessage());

    input.addEventListener('keydown', (e) => {
      // keyCode 229 = IME 正在组合输入，绝不拦截
      if (e.keyCode === 229) {
        return;
      }
      // IME composing 时不处理任何快捷键
      if (isComposing || e.isComposing) {
        return;
      }
      // Enter 发送消息（Shift+Enter 换行）
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      }
    });

    input.addEventListener('input', () => this.autoResize(input));


    // 拍照上传 — 点击弹出选择菜单
    const photoBtn = document.getElementById('photoBtn');
    const fileInput = document.getElementById('fileInput');
    photoBtn.addEventListener('click', () => this.showPhotoMenu());
    fileInput.addEventListener('change', (e) => this.handlePhotoUpload(e));
    document.getElementById('chatMessages').addEventListener('click', event => {
      const action = event.target.closest('[data-welcome-action]')?.dataset.welcomeAction;
      if (action === 'photo') this.showPhotoMenu();
      if (action === 'exercise') this.showExercisePanel();
      if (action === 'weight') {
        if (!input.value.trim()) input.value = '今天体重 ';
        this.autoResize(input);
        input.focus();
      }
    });

    // 功能菜单 — 点击展开/关闭
    const menuButton = document.getElementById('menuBtn');
    const menuDropdown = document.getElementById('menuDropdown');
    const setMenuOpen = open => {
      menuDropdown.style.display = open ? 'block' : 'none';
      menuButton.setAttribute('aria-expanded', String(open));
    };
    menuButton.addEventListener('click', (e) => {
      e.stopPropagation();
      setMenuOpen(menuDropdown.style.display === 'none');
    });
    document.addEventListener('click', () => setMenuOpen(false));
    menuDropdown.addEventListener('click', e => e.stopPropagation());
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && menuDropdown.style.display !== 'none') {
        setMenuOpen(false);
        menuButton.focus();
      }
    });

    // 菜单项 — 主题切换
    document.getElementById('menuTheme').addEventListener('click', () => {
      this.cycleTheme();
      setMenuOpen(false);
    });

    // 菜单项 — 字体大小
    document.getElementById('menuFont').addEventListener('click', (e) => {
      e.stopPropagation();
      setMenuOpen(false);
      this.toggleFontPopover();
    });
    document.getElementById('fontPopover').addEventListener('click', (e) => e.stopPropagation());
    document.querySelectorAll('.font-size-opt').forEach(opt => {
      opt.addEventListener('click', () => {
        const scale = parseFloat(opt.dataset.scale);
        this.setFontScale(scale);
      });
    });
    document.addEventListener('click', () => {
      document.getElementById('fontPopover').classList.remove('show');
    });

    // 菜单项 — 查看上下文
    document.getElementById('menuContext').addEventListener('click', () => {
      setMenuOpen(false);
      this.showContext();
    });
    document.getElementById('closeContext').addEventListener('click', () => {
      document.getElementById('contextOverlay').style.display = 'none';
    });
    document.getElementById('contextOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'contextOverlay') {
        document.getElementById('contextOverlay').style.display = 'none';
      }
    });

    // 菜单项 — 模型设置
    document.getElementById('menuSettings').addEventListener('click', () => {
      setMenuOpen(false);
      this.showSettings();
    });
    document.getElementById('closeSettings').addEventListener('click', () => {
      document.getElementById('settingsOverlay').style.display = 'none';
    });
    document.getElementById('settingsOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'settingsOverlay') {
        document.getElementById('settingsOverlay').style.display = 'none';
      }
    });
    document.getElementById('setTemperature').addEventListener('input', (e) => {
      document.getElementById('setTemperatureVal').textContent = parseFloat(e.target.value).toFixed(1);
    });
    document.getElementById('settingsSave').addEventListener('click', () => this._saveSettings());
    document.getElementById('settingsReset').addEventListener('click', () => this._resetSettings());
    document.getElementById('presetK3').addEventListener('click', () => this._applyPresetK3());

    // 菜单项 — 提醒设置（阶段四 · 主动陪伴）
    document.getElementById('menuReminders').addEventListener('click', () => {
      setMenuOpen(false);
      this.showReminders();
    });
    document.getElementById('closeReminders').addEventListener('click', () => {
      document.getElementById('remindersOverlay').style.display = 'none';
    });
    document.getElementById('remindersOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'remindersOverlay') {
        document.getElementById('remindersOverlay').style.display = 'none';
      }
    });
    document.getElementById('remindersSave').addEventListener('click', () => this._saveReminders());

    // 菜单项 — 蓝牙体脂秤（AFU-BH-TZ-B1 沃莱）
    document.getElementById('menuScale').addEventListener('click', () => {
      setMenuOpen(false);
      this.openScalePanel();
    });
    document.getElementById('scaleCloseBtn').addEventListener('click', () => this.closeScalePanel());
    document.getElementById('scaleOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'scaleOverlay' && !this.scaleManager.isBusy()) {
        this.closeScalePanel();
      }
    });
    document.getElementById('scaleStartBtn').addEventListener('click', () => this.startWeighing());
    document.getElementById('scaleCancelBtn').addEventListener('click', () => {
      this.scaleManager.stopSession('stopped').catch(() => {});
    });
    document.getElementById('scaleCopyLogBtn').addEventListener('click', () => this._copyScaleLog());
    // v3.29.1：输入框上方快捷栏改为运动/宠物/修仙，原「蓝牙称重」快捷按钮已移除（称走入菜单「蓝牙体脂秤」）

    // 菜单项 — 每日结算设置
    document.getElementById('menuSettlement').addEventListener('click', () => {
      setMenuOpen(false);
      this.showSettlement();
    });
    document.getElementById('closeSettlement').addEventListener('click', () => {
      document.getElementById('settlementOverlay').style.display = 'none';
    });
    document.getElementById('settlementOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'settlementOverlay') {
        document.getElementById('settlementOverlay').style.display = 'none';
      }
    });
    document.getElementById('settlementSave').addEventListener('click', () => this._saveSettlement());
    document.getElementById('settlementReset').addEventListener('click', () => this._resetSettlement());
    document.getElementById('viewLastSettlement').addEventListener('click', () => this._viewLastSettlement().catch(() => {
      this.showToast('暂时无法打开结算记录', '', 'error');
    }));

    // 菜单项 — Token 用量
    document.getElementById('menuToken').addEventListener('click', () => {
      setMenuOpen(false);
      const bar = document.getElementById('tokenBar');
      bar.style.display = bar.style.display === 'none' ? 'block' : 'none';
    });

    // 菜单项 — 更新日志
    document.getElementById('menuChangelog').addEventListener('click', () => {
      setMenuOpen(false);
      this.showChangelog();
    });
    document.getElementById('closeChangelog').addEventListener('click', () => {
      document.getElementById('changelogOverlay').style.display = 'none';
    });
    document.getElementById('changelogOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'changelogOverlay') {
        document.getElementById('changelogOverlay').style.display = 'none';
      }
    });

    // 菜单项 — 重建索引
    document.getElementById('menuRebuild').addEventListener('click', () => {
      setMenuOpen(false);
      if (confirm('确定要重建 INDEX.md 索引文件吗？\n\n这会重新扫描所有 MD 文件并更新索引，不会删除任何数据。')) {
        this.rebuildIndex();
      }
    });

    // 菜单项 — 刷新习惯总结
    document.getElementById('menuRefreshHabits').addEventListener('click', () => {
      setMenuOpen(false);
      if (confirm('确定要刷新习惯总结吗？\n\n轻伴会复核近 21 天的对话记录，并把新证据合并到习惯档案。')) {
        this.refreshHabits();
      }
    });

    // 菜单项 — 重置数据
    document.getElementById('menuReset').addEventListener('click', () => {
      setMenuOpen(false);
      if (confirm('确定要重置所有数据吗？\n\n这将清除全部对话历史、饮食记录、身体指标等数据，且无法恢复！')) {
        this.resetData();
      }
    });

    // 菜单项 — 模拟次日
    document.getElementById('menuNextDay').addEventListener('click', () => {
      setMenuOpen(false);
      if (confirm('确定要模拟次日吗？\n\n这将触发跨天总结流程，保存当前对话并开始新的一天。')) {
        this.advanceDay();
      }
    });

    // 菜单项 — 数据备份
    document.getElementById('menuBackup').addEventListener('click', () => {
      setMenuOpen(false);
      this._openBackupPanel();
    });
    document.getElementById('closeBackup').addEventListener('click', () => {
      document.getElementById('backupOverlay').style.display = 'none';
    });
    document.getElementById('backupOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'backupOverlay') {
        document.getElementById('backupOverlay').style.display = 'none';
      }
    });
    document.getElementById('backupExportBtn').addEventListener('click', () => this._exportBackup());
    document.getElementById('backupImportBtn').addEventListener('click', () => {
      document.getElementById('backupImportInput').click();
    });
    document.getElementById('backupImportInput').addEventListener('change', (e) => this._importBackupFile(e.target));
    document.getElementById('backupSnapshotBtn').addEventListener('click', () => this._snapshotNow());
    document.getElementById('backupSnapshotList').addEventListener('click', (e) => this._onSnapshotListClick(e));

    // 跨天结算状态条 + 步骤明细弹窗
    const viewYesterdaySettlement = () => {
      setMenuOpen(false);
      void this._viewLastSettlement({ yesterday: true }).catch(() => this.showToast('暂时无法打开结算记录', '', 'error'));
    };
    document.getElementById('viewYesterdaySettlement').addEventListener('click', viewYesterdaySettlement);
    document.getElementById('menuYesterdaySettlement').addEventListener('click', viewYesterdaySettlement);
    document.getElementById('menuDailyAdvice').addEventListener('click', () => {
      setMenuOpen(false);
      this._openDailyAdvice();
    });
    document.getElementById('dismissSettlement').addEventListener('click', () => {
      const strip = document.getElementById('rolloverStrip');
      localStorage.setItem(SETTLEMENT_SEEN_KEY, strip.dataset.notice);
      strip.hidden = true;
      menuButton.focus();
    });
    document.getElementById('dismissDailyAdvice').addEventListener('click', () => {
      const card = document.getElementById('dailyAdvice');
      localStorage.setItem(DAILY_ADVICE_SEEN_KEY, card.dataset.date);
      this._revealedAdviceDate = null;
      card.hidden = true;
      menuButton.focus();
    });
    document.getElementById('retryDailyAdvice').addEventListener('click', () => void this._refreshDailyAdvice({ force: true }));
    document.getElementById('rolloverDetailList').addEventListener('click', e => {
      if (e.target.closest('[data-habit-trace]')) this._openHabitTrace();
      const day = this._settlementDetailDay();
      if (e.target.closest('[data-rollover-retry-habits]') && !this._rolloverBgActive && day) {
        this._resumeRolloverPending(day, { retryHabits: true });
      }
    });
    document.getElementById('closeRollover').addEventListener('click', () => this._closeRolloverDetail());
    document.getElementById('retrySettlement').addEventListener('click', () => {
      void this._runRolloverQueueInBackground({ source: 'manual', force: true });
    });
    document.getElementById('settlementDiagnostics').addEventListener('toggle', e => {
      if (e.target.open) void this._updateSettlementDiagnostics();
    });
    document.getElementById('copySettlementDiagnostics').addEventListener('click', () => void this._copySettlementDiagnostics());
    document.getElementById('rolloverOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'rolloverOverlay') this._closeRolloverDetail();
    });
    document.getElementById('manualHabitTrace').addEventListener('click', () => this._openHabitTrace());
    document.getElementById('habitTraceSelect').addEventListener('change', e => {
      this._habitTraceSelection = e.target.value === '' ? null : this._habitRequestTraces[Number(e.target.value)];
      this._renderHabitTrace();
    });
    document.getElementById('habitTraceOverlay').addEventListener('click', e => {
      if (e.target.id !== 'habitTraceOverlay' && e.target.id !== 'closeHabitTrace') return;
      this._habitTraceOpen = false;
      document.getElementById('habitTraceOverlay').style.display = 'none';
    });

    this._bindHealthPage();

    // 菜单项 — 日历（日期徽章已从顶栏移入功能菜单）
    document.getElementById('menuCalendar').addEventListener('click', () => {
      setMenuOpen(false);
      this.showCalendar();
    });
    document.getElementById('closeCalendar').addEventListener('click', () => {
      document.getElementById('calendarOverlay').style.display = 'none';
    });
    document.getElementById('calendarOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'calendarOverlay') {
        document.getElementById('calendarOverlay').style.display = 'none';
      }
    });
    document.getElementById('calPrevMonth').addEventListener('click', () => this._calendarNav(-1));
    document.getElementById('calNextMonth').addEventListener('click', () => this._calendarNav(1));

    // 历史记录查看器关闭
    document.getElementById('closeHistory').addEventListener('click', () => {
      document.getElementById('historyOverlay').style.display = 'none';
    });
    document.getElementById('historyOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'historyOverlay') {
        document.getElementById('historyOverlay').style.display = 'none';
      }
    });

    // 记忆面板
    document.getElementById('memoryBtn').addEventListener('click', () => this.showMemory());
    document.getElementById('closeMemory').addEventListener('click', () => {
      document.getElementById('memoryOverlay').classList.remove('show');
    });
    document.getElementById('memoryOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'memoryOverlay') {
        document.getElementById('memoryOverlay').classList.remove('show');
      }
    });

    // 菜单项 — Auto Dream — 生成周报/月报/模式分析（已从顶栏移入功能菜单）
    document.getElementById('menuAutoDream').addEventListener('click', () => {
      setMenuOpen(false);
      this.runAutoDream();
    });

    // 更多功能菜单打开打卡面板
    document.getElementById('menuHabit').addEventListener('click', () => {
      setMenuOpen(false);
      this.showHabitPanel();
    });
    document.getElementById('closeHabit').addEventListener('click', () => {
      document.getElementById('habitOverlay').style.display = 'none';
    });
    document.getElementById('habitOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'habitOverlay') {
        document.getElementById('habitOverlay').style.display = 'none';
      }
    });
    document.getElementById('habitPrevDay').addEventListener('click', () => this._habitNavDay(-1));
    document.getElementById('habitNextDay').addEventListener('click', () => this._habitNavDay(1));
    document.getElementById('habitAddBtn').addEventListener('click', () => this._showHabitAddForm());
    document.getElementById('closeHabitAdd').addEventListener('click', () => {
      document.getElementById('habitAddOverlay').style.display = 'none';
    });
    document.getElementById('habitAddOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'habitAddOverlay') {
        document.getElementById('habitAddOverlay').style.display = 'none';
      }
    });
    document.getElementById('habitAddConfirm').addEventListener('click', () => this._confirmAddHabit());
    document.getElementById('habitSuggestBtn').addEventListener('click', () => this._loadHabitSuggestions());
    // 图标选择器
    document.querySelectorAll('.habit-icon-option').forEach(opt => {
      opt.addEventListener('click', () => {
        document.querySelectorAll('.habit-icon-option').forEach(o => o.classList.remove('active'));
        opt.classList.add('active');
      });
    });
    // 自定义打卡弹窗
    document.getElementById('closeHabitCustomCheckin').addEventListener('click', () => {
      document.getElementById('habitCustomCheckinOverlay').style.display = 'none';
    });
    document.getElementById('habitCustomCheckinOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'habitCustomCheckinOverlay') {
        document.getElementById('habitCustomCheckinOverlay').style.display = 'none';
      }
    });
    document.getElementById('habitCustomConfirm').addEventListener('click', () => this._confirmCustomCheckin());

    // 运动面板（v3.22.0）
    document.getElementById('quickExerciseBtn').addEventListener('click', () => this.showExercisePanel());
    document.getElementById('closeExercise').addEventListener('click', () => this._closeExercisePanel());
    document.getElementById('exerciseOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'exerciseOverlay') {
        this._closeExercisePanel();
      }
    });
    document.getElementById('exercisePresetAddBtn').addEventListener('click', () => this._showExercisePresetManage());
    document.getElementById('closeExercisePreset').addEventListener('click', () => {
      document.getElementById('exercisePresetOverlay').style.display = 'none';
    });
    document.getElementById('exercisePresetOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'exercisePresetOverlay') {
        document.getElementById('exercisePresetOverlay').style.display = 'none';
      }
    });
    document.getElementById('exercisePresetConfirm').addEventListener('click', () => this._confirmAddExercisePreset());
    document.querySelectorAll('.exercise-icon-option').forEach(opt => {
      opt.addEventListener('click', () => {
        document.querySelectorAll('.exercise-icon-option').forEach(o => o.classList.remove('active'));
        opt.classList.add('active');
      });
    });

    // 聊天快捷栏打开宠物面板
    document.getElementById('quickPetBtn').addEventListener('click', () => this.showPetPanel());
    document.getElementById('closePet').addEventListener('click', () => {
      document.getElementById('petOverlay').style.display = 'none';
    });
    document.getElementById('petOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'petOverlay') {
        document.getElementById('petOverlay').style.display = 'none';
      }
    });
    document.getElementById('petContent').addEventListener('click', (e) => this._onPetContentClick(e));

    document.getElementById('quickCultBtn').addEventListener('click', () => {
      setMenuOpen(false);
      this.showCultPanel();
    });
    document.getElementById('closeCult').addEventListener('click', () => {
      document.getElementById('cultOverlay').style.display = 'none';
    });
    document.getElementById('cultOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'cultOverlay') {
        document.getElementById('cultOverlay').style.display = 'none';
      }
    });
    document.getElementById('cultContent').addEventListener('click', (e) => this._onCultContentClick(e));

    // 关闭文件查看器
    document.getElementById('closeViewer').addEventListener('click', () => {
      document.getElementById('fileViewer').classList.remove('show');
    });
    document.getElementById('fileViewer').addEventListener('click', (e) => {
      if (e.target.id === 'fileViewer') {
        document.getElementById('fileViewer').classList.remove('show');
      }
    });
  }

  // 构建图片预识别的辅助上下文：用户食物种类清单 + 当日对话记录
  // 供视觉模型结合"用户平时吃什么、今天聊了什么"识别图片（家常菜名、上午提过的餐食不再凭空猜）
  // 任一部分读取失败只跳过该部分，全部为空时返回空串 — 识别仍按原极简提示词进行
  // 构建图片识别辅助上下文：IO 在这里（读清单/取历史），组装交给
  // SparkLLM.buildRecognitionContext 纯函数；userText 为用户随图发送的文字
  async _buildRecognitionContext(userText = '') {
    const parts = { userText, foodTypesMd: '', historyLines: [] };
    try {
      const foodTypes = await this.fm.readFile('rules/food-types.md');
      // 全部分类均为"(暂无记录)"的初始模板不注入，避免浪费 token
      const hasEntry = foodTypes && foodTypes.split('\n').some(l => /^- /.test(l) && !l.includes('暂无记录'));
      if (hasEntry) {
        parts.foodTypesMd = foodTypes.substring(0, 1500);
      }
    } catch (_) { /* 清单读取失败不影响识别 */ }
    try {
      // 当前图片消息在识别完成后才入历史（addUserPhotoMessage），此处不会自引用
      const history = this.chatManager.getHistory().filter(m => m.role !== 'system');
      const MAX_CHARS = 2000;
      const lines = [];
      let total = 0;
      for (let i = history.length - 1; i >= 0; i--) {
        const text = typeof history[i].content === 'string' ? history[i].content.trim() : '';
        if (!text) continue;
        const line = `${history[i].role === 'user' ? '用户' : 'AI'}: ${text}`;
        if (total + line.length > MAX_CHARS) break;
        lines.unshift(line);
        total += line.length;
      }
      parts.historyLines = lines;
    } catch (_) { /* 历史读取失败不影响识别 */ }
    return SparkLLM.buildRecognitionContext(parts);
  }

  _confirmBodyReport(report) {
    const card = document.createElement('form');
    card.className = 'body-report-form';
    card.setAttribute('aria-label', '确认体脂记录');
    card.innerHTML = `<div class="body-report-title">确认体脂记录</div><p class="settings-note"></p>
      <div class="body-report-fields">
        <label>测量日期<input name="date" type="date" required></label>
        <label>测量时间<input name="time" type="time"></label>
        <label>体重（kg）<input name="weight" type="number" min="0.01" max="500" step="any" inputmode="decimal" required></label>
        <label>基础代谢（千卡/天）<input name="bmr" type="number" min="500" max="4500" step="any" inputmode="decimal" placeholder="可留空"></label>
        <label>报告来源<input name="reportName" type="text" maxlength="48" placeholder="品牌或型号，可留空"></label>
      </div><details class="body-report-extra"><summary>其他身体指标</summary><div class="body-report-fields"></div></details>
      <p class="body-report-status" role="status"></p>
      <div class="body-report-actions"><button type="button" class="btn" data-skip>跳过</button>
      <button type="submit" class="btn accent">确认记录</button></div>`;
    card.querySelector('.settings-note').textContent = report.date ? '请确认是你的记录' : '日期未识别，已填今天，可修改';
    const { date, time, weight, bmr } = card.elements;
    date.value = report.date || this.chatManager._getToday();
    time.value = report.time;
    weight.value = report.weightKg;
    bmr.value = report.bmrKcal ?? '';
    card.elements.reportName.value = report.reportName ?? (report.reportSource === 'afu-welland' ? '阿福 · 沃莱体脂报告' : '');
    const extra = card.querySelector('.body-report-extra');
    const fieldEntries = Object.entries(BODY_METRICS).filter(([key]) => key !== 'weightKg' && key !== 'bmrKcal');
    const picked = fieldEntries.filter(([key]) => report.metrics?.[key] != null).length;
    extra.querySelector('summary').textContent = picked ? `其他身体指标 · 已识别 ${picked} 项` : '补充身体指标';
    extra.querySelector('.body-report-fields').innerHTML = fieldEntries.map(([key, metric]) =>
      `<label>${metric.label}${metric.unit ? '（' + metric.unit + '）' : ''}<input name="${key}" type="number" min="${metric.min ?? 0}" max="${metric.max}" step="any" inputmode="decimal" placeholder="可留空"></label>`).join('');
    for (const [key] of fieldEntries) card.elements[key].value = report.metrics?.[key] ?? '';
    const bubble = this._createStreamingMessage();
    bubble.classList.remove('streaming');
    bubble.appendChild(card);
    this._scrollToBottom();
    return new Promise(resolve => {
      const skip = card.querySelector('[data-skip]');
      const submit = card.querySelector('[type="submit"]');
      skip.addEventListener('click', () => { bubble.remove(); resolve(null); }, { once: true });
      card.addEventListener('submit', async event => {
        event.preventDefault();
        submit.disabled = skip.disabled = true;
        try {
          const metrics = Object.fromEntries(fieldEntries.filter(([key]) => card.elements[key].value !== '')
            .map(([key]) => [key, card.elements[key].valueAsNumber]));
          const saved = await saveBodyReport(this.fm, { date: date.value, time: time.value, metrics,
            weightKg: weight.valueAsNumber, bmrKcal: bmr.value ? bmr.valueAsNumber : null, reportSource: report.reportSource,
            reportName: card.elements.reportName.value });
          bubble.remove();
          resolve(saved);
        } catch (error) {
          card.querySelector('.body-report-status').textContent = error.message || '保存失败，请重试';
          submit.disabled = skip.disabled = false;
        }
      });
    });
  }

  // ===== 发送消息 =====
  // overrideText：非空时以该文本直接发送（体脂秤同步等系统触发路径），不读输入框、不带图片
  async sendMessage(overrideText = null) {
    if (this.isProcessing) return this._sendMessage(overrideText);
    await this._checkDayRollover();
    return this._withLiveChat(() => this._sendMessage(overrideText));
  }

  _withLiveChat(work) {
    return withSettlementLock('live-chat', async () => {
      const saved = this.fm.db && await this.chatManager.loadHistory();
      if (saved && saved.date !== this.chatManager.currentDate) this._applyLiveHistory(saved);
      return work();
    }, { wait: true });
  }

  async _sendMessage(overrideText) {
    if (this.isProcessing) {
      this.showToast('上一条还在处理中', '请稍候，或等待自动恢复后重试', 'info');
      return;
    }

    const input = document.getElementById('messageInput');
    const text = overrideText !== null ? String(overrideText) : input.value.trim();
    const hasPhotos = overrideText === null && this.pendingPhotos.length > 0;
    const sentPhotos = hasPhotos ? [...this.pendingPhotos] : [];
    if (!text && !hasPhotos) return;
    const healthRef = overrideText === null ? this._pendingHealthRef : null;

    // 构建用户消息
    let userContent;
    let reportAnalysis = null;
    const photos = hasPhotos ? [...this.pendingPhotos] : [];
    if (hasPhotos) {
      // 有图片(支持多张) — 先显示用户消息，图片预识别放到 setProcessing 之后（状态条可显示「识别图片中」）
      this.addMessage('user', text || '', photos);
      this.pendingPhotos = [];
      this.clearPhotoPreview();
    } else {
      // 纯文字
      this.addMessage('user', text);
    }

    if (overrideText === null) {
      input.value = '';
      this._clearHealthContext();
      this.autoResize(input);
    }
    this.setProcessing(true);

    // 显示 typing 指示器（等待完整响应）
    this.showTyping();

    let recognition = '';
    if (hasPhotos) {
      // 两阶段发送第一阶段：图片单独发给视觉模型预识别（极简提示词 + 辅助上下文：食物清单/当日对话），
      // 识别文字并入消息后主对话保持纯文本 — 不再每轮工具调用重复编码图片、不切换视觉模型、可命中响应缓存
      this._reqStage = 'recognizing';
      this._showReqStatus();
      let recogContext = '';
      try { recogContext = await this._buildRecognitionContext(text); } catch (_) { /* 上下文构建失败按零上下文识别 */ }
      try {
        recognition = await this.llm.recognizeImages(photos, recogContext ? { context: recogContext } : {});
      } catch (e) {
        console.warn('[sendMessage] 图片预识别失败，回退为原图+文字直发:', e.message);
      }
      const bodyReport = parseBodyReportRecognition(recognition);
      if (bodyReport.hasBodyReport) {
        this._reqStage = 'waiting-user';
        this._clearProcessingWatchdog();
        this.hideTyping();
        const summaries = [];
        const measurements = [];
        for (const report of bodyReport.reports) {
          const saved = await this._confirmBodyReport(report);
          if (!saved) continue;
          const bmr = bodyMetricValue(saved, 'bmrKcal');
          const more = Object.keys(BODY_METRICS).filter(key => !['weightKg', 'bmrKcal'].includes(key) && bodyMetricValue(saved, key) !== null).length;
          summaries.push(`已记录 **${bodyMetricValue(saved, 'weightKg')} kg** · ${saved.date}${bmr != null
            ? `\n\n基础代谢约 **${bmr} 千卡/天** · ${bodyReportSource(saved.report?.source, saved.report?.name)}` : ''}${more ? `\n\n同时记录了 ${more} 项身体指标，可在「健康 → 详细趋势」查看。` : ''}`);
          measurements.push({ date: saved.date, readings: bodyReadingLines(saved) });
        }
        const evidence = measurements.map(item => item.date + '\n' + item.readings.map(line => '- ' + line).join('\n'));
        recognition = [bodyReport.text, ...evidence].filter(Boolean).join('\n\n');
        this.chatManager.addUserPhotoMessage(text || '', photos, recognition);
        const reportOnly = !bodyReport.text && (!text || /^(?:帮我|请)?(?:记录|保存|看一下|看看)?(?:今天的?)?(?:体重|体脂|称重|体脂报告)[。！]?$/u.test(text));
        const skippedMessage = bodyReport.reports.length ? '已跳过这次体脂记录。' : '这张体脂报告的体重没读清，可以重新发一张。';
        if (reportOnly && !measurements.length) {
          this._lastSendContext = null;
          this.chatManager.addAssistantMessage(skippedMessage);
          this.addMessage('assistant', skippedMessage);
          this.setProcessing(false);
          this.updateContextInfo();
          return;
        }
        if (measurements.length) {
          reportAnalysis = { receipt: summaries.join('\n\n'), review: reportOnly && !healthRef ? {
            kind: 'body-report', date: measurements.at(-1).date, facts: { measurements }, paths: [BODY_HISTORY_KEY]
          } : null };
        }
        this.setProcessing(true);
        this.showTyping();
        const analysisRequest = measurements.length ? '请解读本次已确认的体脂报告。有需要时查询截至测量日期的历史，仅用可比读数说明变化，优先讲最值得关注的一两项。' : '';
        userContent = [text, bodyReport.text && '[图片识别] ' + bodyReport.text,
          '[体脂报告已处理] ' + (reportAnalysis?.review ? '请参考本轮已确认的测量数据。' : evidence.join('\n\n') || skippedMessage),
          analysisRequest].filter(Boolean).join('\n\n');
      } else {
        if (recognition) {
          userContent = text ? `${text}\n[图片识别] ${recognition}` : `[图片识别] ${recognition}`;
        } else {
          // 预识别失败/为空 — 回退旧行为：图片数组直发（视觉模型接管，行为同旧版）
          const parts = [];
          if (text) parts.push({ type: 'text', text });
          for (const photo of photos) parts.push({ type: 'image_url', image_url: { url: photo } });
          userContent = parts;
        }
        this.chatManager.addUserPhotoMessage(text || '', photos, recognition);
      }
    } else {
      userContent = text;
      this.chatManager.addUserMessage(text, overrideText !== null);
    }

    // 保存上下文用于网络中断后重试（userContent 已含识别文字，重试不会重复识别）
    this._lastSendContext = { userContent, sentPhotos: photos, healthRef, reportAnalysis };

    // 同一天内不压缩上下文，避免单天对话产生遗忘感
    // 上下文压缩改为仅在跨天(advanceDay)时通过存档+清空来处理

    try {
      // 调用流式 LLM 服务（实时渲染，首字即出；自带重试/中断恢复）
      const result = await this._streamRender(userContent, healthRef, reportAnalysis);

      // 记录到对话历史
      this.chatManager.addAssistantMessage(result.content, result.nutritionProgress);

      // 如果之前发了图片，把历史中的图片消息替换为文本摘要
      if (sentPhotos.length > 0) {
        this.chatManager.replaceLastPhotoMessage(result.content);
      }

      // 记录 token 用量
      if (result.usage) {
        await this.chatManager.recordTokenUsage(result.usage);
        this.updateTokenBar();
      }
      // 记录当前模型
      if (result.model) {
        this._currentModel = result.model;
        this.updateTokenBar();
      }

      // 更新工具日志
      this.renderToolLog(result.toolCalls);

      // 更新文件树（文件可能已被修改）
      await this.renderFileTree();

      // 网络中断时继续显示重试按钮
      if (result.content && result.content.includes('网络中断')) {
        const lastMsg = document.querySelector('#chatMessages .message.assistant:last-child');
        this._appendRetryButton(lastMsg);
      }
    } catch (err) {
      this._showChatSendError(err, reportAnalysis);
    }

    this.setProcessing(false);
    this.updateContextInfo();
  }

  _showChatSendError(error, reportAnalysis) {
    this.hideTyping();
    const notice = reportAnalysis ? 'AI 解读暂未完成，可以重试。' : `出错了：${error.message}`;
    const content = [reportAnalysis?.receipt, notice].filter(Boolean).join('\n\n');
    const last = document.querySelector('#chatMessages .message.assistant:last-child');
    if (last?.classList.contains('streaming')) {
      last.classList.remove('streaming');
      last.querySelector('.stream-cursor')?.remove();
      const message = document.createElement('div');
      message.textContent = notice;
      last.appendChild(message);
    } else this.addMessage('assistant', content);
    if (reportAnalysis) this.chatManager.addAssistantMessage(content);
    this._appendRetryButton(null);
  }

  // 添加重试按钮到消息元素
  _appendRetryButton(target) {
    if (!target) {
      target = document.querySelector('#chatMessages .message.assistant:last-child');
    }
    if (!target) return;
    // 避免重复添加
    if (target.querySelector('.stream-retry-btn')) return;
    const retryBtn = document.createElement('button');
    retryBtn.className = 'btn accent stream-retry-btn';
    retryBtn.textContent = '🔄 重试';
    retryBtn.style.cssText = 'margin-top:8px;font-size:13px;padding:4px 16px;';
    retryBtn.onclick = () => this._retryLastMessage();
    target.appendChild(retryBtn);
    this._scrollToBottom();
  }

  // 网络中断/后台中断后重试上一次消息
  async _retryLastMessage() {
    if (this.isProcessing) return;
    await this._checkDayRollover();
    return this._withLiveChat(() => this._retryChatTurn());
  }

  async _retryChatTurn() {
    if (!this._lastSendContext || this.isProcessing) return;

    const { userContent, healthRef, reportAnalysis } = this._lastSendContext;

    // 移除历史中最后一条 assistant 消息（可能是部分内容或错误）
    const history = this.chatManager.getHistory();
    if (history.length > 0 && history[history.length - 1].role === 'assistant') {
      this.chatManager.history.pop();
      this.chatManager.saveHistory();
    }

    // 移除 UI 中最后一条 assistant 消息
    const messages = document.getElementById('chatMessages');
    const lastAssistant = messages.querySelector('.message.assistant:last-child');
    if (lastAssistant) lastAssistant.remove();

    // 重新执行 LLM 请求（非流式）
    this.setProcessing(true);
    this.showTyping();

    try {
      const result = await this._streamRender(userContent, healthRef, reportAnalysis);

      this.chatManager.addAssistantMessage(result.content, result.nutritionProgress);

      if (result.usage) {
        await this.chatManager.recordTokenUsage(result.usage);
        this.updateTokenBar();
      }
      if (result.model) {
        this._currentModel = result.model;
        this.updateTokenBar();
      }

      this.renderToolLog(result.toolCalls);
      await this.renderFileTree();

      // 网络中断时继续显示重试按钮
      if (result.content && result.content.includes('网络中断')) {
        const lastMsg = document.querySelector('#chatMessages .message.assistant:last-child');
        this._appendRetryButton(lastMsg);
      }
    } catch (err) {
      this._showChatSendError(err, reportAnalysis);
    }

    this.setProcessing(false);
    this.updateContextInfo();
  }

  // ===== 蓝牙体脂秤（AFU-BH-TZ-B1 · 沃莱）=====
  // 流程：蓝牙直读体重+阻抗 → 本地按官方公式算体成分 → 写入 BODY_METRICS.md
  // → 以「[体脂秤同步]」用户消息触发一轮对话，AI 经系统提示词注入读到新数据并分析

  // autoStart：输入框上方快捷按钮点开时直接进入搜索阶段（免二次点击）
  openScalePanel(autoStart = false) {
    const overlay = document.getElementById('scaleOverlay');
    // 称重进行中：只把弹窗调回前台，不重置状态（实时体重/状态继续显示）
    if (this.scaleManager.isBusy()) {
      overlay.style.display = 'flex';
      return;
    }
    // 与 settingsOverlay 同款：.file-viewer 的 CSS 默认 display:none，
    // 须以内联 flex 覆盖（此前只清内联值导致弹窗"点了没反应"）
    overlay.style.display = 'flex';
    document.getElementById('scaleStatus').textContent = '支持蚂蚁阿福 AFU-BH-TZ-B1（沃莱代工）。点击开始后，赤脚站上秤并保持静止，直到提示完成。';
    document.getElementById('scaleLive').style.display = 'none';
    document.getElementById('scaleResult').style.display = 'none';
    document.getElementById('scaleCancelBtn').style.display = 'none';
    const startBtn = document.getElementById('scaleStartBtn');
    startBtn.disabled = false;
    startBtn.textContent = '🔗 开始称重';
    if (!this.scaleManager.isAvailable()) {
      document.getElementById('scaleStatus').textContent = '⚠️ 当前环境不可用：浏览器网页版不支持蓝牙，请在轻伴 APK 中使用此功能。';
      startBtn.disabled = true;
      return;
    }
    if (autoStart && !this.scaleManager.isBusy()) {
      this.startWeighing();
    }
  }

  async closeScalePanel() {
    if (this.scaleManager.isBusy()) {
      await this.scaleManager.stopSession('stopped').catch(() => {});
    }
    document.getElementById('scaleOverlay').style.display = 'none';
  }

  async startWeighing() {
    if (this.scaleManager.isBusy()) return;
    const statusEl = document.getElementById('scaleStatus');
    const liveEl = document.getElementById('scaleLive');
    const liveVal = document.getElementById('scaleLiveValue');
    const resultEl = document.getElementById('scaleResult');
    const startBtn = document.getElementById('scaleStartBtn');
    const cancelBtn = document.getElementById('scaleCancelBtn');
    startBtn.disabled = true;
    cancelBtn.style.display = '';
    resultEl.style.display = 'none';
    scaleLog('I', '── UI：用户点击「开始称重」');

    try {
      const raw = await this.scaleManager.startSession({
        onStatus: (stage, detail) => { statusEl.textContent = detail; },
        onLiveWeight: (kg) => {
          liveEl.style.display = '';
          liveVal.textContent = kg.toFixed(1);
        },
        onHistory: () => {}
      });

      // 本地计算体成分：沃莱 A1 由 scale-manager 直接带回 Segal 估算结果；
      // B1（若接到）在此用官方公式计算 —— 秤只给体重+阻抗
      const profile = parseProfileMd(await this.fm.readFile('PROFILE.md'));
      let bodyFat = raw.bodyFatPercent != null ? raw.bodyFatPercent : null;
      let comp = raw.composition || null;
      if (bodyFat === null && raw.impedanceOhm && raw.protocol !== 'welland') {
        bodyFat = AfuB1.bodyFatPercent(raw.weightKg, profile.heightCm, profile.age, profile.sex, raw.impedanceOhm);
        if (bodyFat !== null) {
          comp = AfuB1.bodyComposition(profile.sex, profile.age, profile.heightCm, raw.weightKg, bodyFat);
        }
      }
      scaleLog('I', `体成分计算: 阻抗=${raw.impedanceOhm ?? '无'} 体脂率=${bodyFat ?? '—'} 来源=${raw.bodyFatPercent != null ? raw.source + '(秤端公式)' : 'B1公式/跳过'}`, {
        profile: { sex: profile.sex, age: profile.age, heightCm: profile.heightCm }
      });
      const meas = {
        weightKg: raw.weightKg, impedanceOhm: raw.impedanceOhm,
        bodyFatPercent: bodyFat, composition: comp, timestamp: raw.timestamp, deviceId: raw.deviceId, bmrKcal: raw.bmrKcal,
        algorithm: raw.protocol === 'welland' ? 'welland-segal-v1' : 'afu-b1-v1'
      };

      // 落盘（含秤内历史补录），AI 下一轮对话经系统提示词即可读到
      const rec = await recordBodyMeasurement(this.fm, meas, profile, new Date(), raw.historyRecords || []);
      this.petManager.onWeight().catch(() => {}); // 宠物称重奖励（v3.23.0）
      await this.renderFileTree();

      // 结果卡片
      const diffStr = rec.diff === null ? '首次记录'
        : `${rec.diff > 0 ? '+' : ''}${rec.diff.toFixed(1)}kg（上次 ${(rec.prevWeight || 0).toFixed(1)}kg）`;
      let html = `⚖️ <b>${meas.weightKg.toFixed(1)}kg</b>　${diffStr}`;
      const readingLines = bodyReadingLines(rec.measurement).filter(line => !line.startsWith('体重 '));
      if (readingLines.length) html += '<br>' + readingLines.slice(0, 4).map(escapeHtml).join('<br>');
      html += `<br><span style="color:var(--muted2);">已保存，可在详细趋势查看${(raw.historyRecords || []).length > 0 ? `，补录秤内历史 ${raw.historyRecords.length} 条` : ''}</span>`;
      resultEl.innerHTML = html;
      resultEl.style.display = '';
      liveEl.style.display = 'none';
      statusEl.textContent = '同步完成 ✓ 正在请 AI 分析本次数据…';

      // 稍作停留后收起弹窗并触发 AI 分析
      setTimeout(() => {
        this.closeScalePanel();
        this._triggerScaleAnalysis(meas, rec);
      }, 2600);
    } catch (err) {
      const msg = err && err.message ? err.message : '称重失败';
      scaleLog('E', `UI 捕获称重失败: ${msg}`);
      statusEl.innerHTML = `❌ ${msg}<br><span style="color:var(--muted2);font-size:12px;">详细过程见「复制调试日志」（或记忆面板 .meta/scale-log.md），反馈问题时请一并附上</span>`;
      liveEl.style.display = 'none';
    } finally {
      cancelBtn.style.display = 'none';
      startBtn.disabled = false;
      startBtn.textContent = '🔗 再称一次';
    }
  }

  // 一键复制体脂秤调试日志（反馈问题用；三路日志中的内存缓冲即完整内容）
  async _copyScaleLog() {
    const text = getScaleLog();
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (_) {
      // WebView 剪贴板 API 不可用时退回 execCommand
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0;';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch (_) { ok = false; }
    }
    this.showToast(ok ? '调试日志已复制' : '复制失败', ok ? '内容较长，可直接粘贴反馈；持久化副本在记忆面板 .meta/scale-log.md' : '请到「记忆」面板打开 .meta/scale-log.md 查看复制', ok ? 'success' : 'info');
    scaleLog('I', `UI：复制调试日志（${ok ? '成功' : '失败'}，${text.length} 字符）`);
  }

  // 称重完成后自动触发 AI：以用户消息形式注入，AI 读取 BODY_METRICS.md 分析
  _triggerScaleAnalysis(meas, rec) {
    scaleLog('I', `UI：触发 AI 分析（addedRow=${rec.addedRow}，prevWeight=${rec.prevWeight ?? '无'}）`);
    const diffStr = rec.diff === null ? '首次记录'
      : `${rec.diff > 0 ? '+' : ''}${rec.diff.toFixed(1)}kg（上次 ${(rec.prevWeight || 0).toFixed(1)}kg）`;
    const lines = [
      '[体脂秤同步] 刚完成一次蓝牙称重，数据已由系统写入 BODY_METRICS.md（体重趋势表与最新数据区均已更新，无需再写入）：',
      `- 体重：${meas.weightKg.toFixed(1)}kg（较上次：${diffStr}）`
    ];
    lines.push(...bodyReadingLines(rec.measurement).filter(line => !line.startsWith('体重 ')).map(line => '- ' + line));
    lines.push('', '请读取 BODY_METRICS.md 中的最新数据，结合近 7 天饮食记录，给我这次称重的分析与建议（体重趋势怎么看、体脂/肌肉变化、饮食或运动要不要调整）。');
    this._sendWhenIdle(lines.join('\n'));
  }

  // 等当前对话处理完再发（体脂秤触发路径用，避免与用户正在进行的对话撞车）
  async _sendWhenIdle(msg, maxWaitMs = 30000) {
    const start = Date.now();
    while (this.isProcessing && Date.now() - start < maxWaitMs) {
      await new Promise(r => setTimeout(r, 600));
    }
    this.sendMessage(msg);
  }

  // 创建流式消息容器
  _createStreamingMessage() {
    const container = document.getElementById('chatMessages');
    const empty = container.querySelector('.empty-chat');
    if (empty) empty.remove();

    const div = document.createElement('div');
    div.className = 'message assistant streaming';
    container.appendChild(div);
    return div;
  }

  // 流式调用 LLM 并实时渲染（被 sendMessage / _retryLastMessage 复用）
  async _streamRender(userContent, healthRef = null, reportAnalysis = null) {
    const container = document.getElementById('chatMessages');
    let bubble, segment;
    let fullText = '', thinking = '', curTool = '', textStart = 0, thinkingStart = 0;
    const following = () => container.scrollHeight - container.scrollTop - container.clientHeight < 48;
    if (reportAnalysis?.receipt) {
      const follow = following();
      const typing = document.getElementById('typingIndicator');
      bubble = this._createStreamingMessage();
      const receipt = document.createElement('div');
      receipt.className = 'body-report-receipt';
      receipt.innerHTML = this.formatMarkdown(reportAnalysis.receipt);
      bubble.appendChild(receipt);
      if (typing) container.appendChild(typing);
      if (follow) this._scrollToBottom();
    }
    const ensureBubble = () => {
      this._clearProcessingWatchdog();
      this.hideTyping();
      bubble ??= this._createStreamingMessage();
      return bubble;
    };
    const render = (text = fullText, final = false, expandThinking = final) => {
      const part = text.slice(textStart);
      const thoughts = thinking.slice(thinkingStart);
      if (final && !part.trim() && !thoughts.trim()) {
        segment?.remove();
        segment = null;
        return;
      }
      if (!segment) {
        segment = document.createElement('div');
        segment.className = 'stream-segment';
        ensureBubble().appendChild(segment);
      }
      this._updateStreamingMessage(segment, part, thoughts, final, curTool, expandThinking);
    };
    const onText = (chunk, full) => {
      const follow = following();
      fullText = full; curTool = '';
      render();
      if (follow) this._scrollToBottom();
    };
    const onTool = (name) => {
      if (name === 'ask_user') return;
      const follow = following();
      curTool = name;
      render();
      if (follow) this._scrollToBottom();
    };
    const onThinking = (chunk, full) => {
      this._clearProcessingWatchdog();
      thinking = full;
      if (segment) render();
    };
    const onAskUser = async (question, options, allowCustom) => {
      this._reqStage = 'waiting-user';
      this._clearProcessingWatchdog();
      const follow = following();
      const turn = ensureBubble();
      curTool = '';
      // 冻结已输出的文字。答完后从追问卡片下方继续显示。
      render(fullText, true, false);
      textStart = fullText.length;
      thinkingStart = thinking.length;
      segment = null;
      let answer;
      try {
        answer = await this._showAskUser(turn, question, options, allowCustom, follow);
      } finally {
        // 下一次模型调用由适配器重新计时，用户作答时间不计入请求耗时。
        this._reqStage = 'waiting-server';
        this._reqStarted = Date.now();
      }
      render();
      return answer;
    };
    const messageIndex = this.chatManager.history.length - 1;
    const message = this.chatManager.history[messageIndex];
    const preferenceSource = message?.role === 'user' && !message._systemGenerated ? {
      messageIndex, userText: messageText(message), date: this.chatManager.currentDate,
    } : null;
    const today = this.chatManager.getEffectiveToday();
    const healthCard = healthRef ? await resolveHealthReference(healthRef, {
      stats: this.statsManager, exercise: this.exerciseManager, fm: this.fm, today
    }).catch(() => null) : null;
    const healthReview = healthCard ? {
      kind: healthCard.kind, date: healthCard.date, facts: healthCard.facts, paths: healthCard.paths
    } : reportAnalysis?.review ?? null;
    const result = healthRef && !healthReview
      ? { content: '现在找不到这张健康卡对应的记录，暂时无法核对。可以回到健康页刷新，查看最新记录。', toolCalls: [] }
      : await this.llmService.chatStream(
      userContent,
      // 末尾的当前用户消息由 userContent 携带，不重复发送（修复历史版本每条请求双发最新消息的问题）
      this.chatManager.getHistoryForRequest(),
      { currentDate: healthReview ? today : this.chatManager.currentDate, preferenceSource, onAskUser, healthReview },
      onText, onTool, onThinking
    );
    if (reportAnalysis && !result.content?.trim()) throw new Error('模型未返回解读');
    this.hideTyping();
    if (bubble || result.content) render(result.content || '', true);
    const nutritionProgress = await loadNutritionProgress(result.toolCalls, this.fm, this.exerciseManager, today)
      .catch(err => {
        console.warn('[App] 读取饮食进度失败:', err);
        return [];
      });
    if (nutritionProgress.length) {
      const follow = following();
      ensureBubble().insertAdjacentHTML('beforeend', renderNutritionProgress(nutritionProgress));
      if (follow) this._scrollToBottom();
    }
    if (bubble) {
      bubble.classList.remove('streaming');
      if (!bubble.childElementCount) bubble.remove();
    }
    const content = [reportAnalysis?.receipt, result.content].filter(Boolean).join('\n\n');
    return { ...result, content, nutritionProgress };
  }

  // 更新流式消息内容（思考区域 + 正文）
  _updateStreamingMessage(div, text, thinking, isFinal = false, toolName = '', expandThinking = isFinal) {
    let html = '';
    // 思考区域（折叠式）
    if (thinking && thinking.trim()) {
      const toggleLabel = isFinal ? '💭 思考过程（点击展开/折叠）' : '💭 思考中...';
      html += `<details class="thinking-block"${expandThinking ? ' open' : ''}>`;
      html += `<summary class="thinking-toggle">${toggleLabel}</summary>`;
      html += `<div class="thinking-content">${this.formatMarkdown(thinking)}</div>`;
      html += `</details>`;
    }
    // 工具调用状态（流式进行中）
    if (toolName && !isFinal) {
      html += `<div class="tool-stream-status">⏳ 正在调用工具：${this.getToolIcon(toolName)} ${toolName}...</div>`;
    }
    // 正文
    if (text && text.trim()) {
      html += this.formatMarkdown(text, { mealCards: isFinal });
    }
    // 流式光标（非最终状态）
    if (!isFinal) {
      html += '<span class="stream-cursor">▋</span>';
    }
    div.innerHTML = html;
  }

  // 滚动到底部
  _scrollToBottom() {
    const container = document.getElementById('chatMessages');
    container.scrollTop = container.scrollHeight;
  }

  // ===== 拍照菜单（拍照 / 从相册选择）=====
  showPhotoMenu() {
    // 移除已存在的菜单
    const old = document.getElementById('photoMenu');
    if (old) { old.remove(); return; }

    const photoBtn = document.getElementById('photoBtn');
    const rect = photoBtn.getBoundingClientRect();

    const menu = document.createElement('div');
    menu.id = 'photoMenu';
    menu.className = 'photo-menu';
    // 定位在拍照按钮上方
    menu.style.left = rect.left + 'px';
    menu.style.bottom = (window.innerHeight - rect.top + 6) + 'px';

    const makeItem = (label, icon, action) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'menu-item';
      item.innerHTML = `<svg class="ico" aria-hidden="true"><use href="#${icon}"/></svg><span>${label}</span>`;
      item.addEventListener('click', () => { menu.remove(); action(); });
      return item;
    };

    menu.appendChild(makeItem('拍餐照 · 一键记录', 'icon-camera', () => this.openCamera(true)));
    menu.appendChild(makeItem('拍照', 'icon-camera', () => this.openCamera(false)));
    menu.appendChild(makeItem('从相册选择', 'icon-folder', () => document.getElementById('fileInput').click()));

    document.body.appendChild(menu);

    // 点击外部关闭
    setTimeout(() => {
      const close = (e) => {
        if (!menu.contains(e.target) && e.target !== photoBtn) {
          menu.remove();
          document.removeEventListener('click', close);
        }
      };
      document.addEventListener('click', close);
    }, 0);
  }

  // 调用摄像头拍照（单张；autoSend=true 时拍完自动附上记录意图并直接发送 — 一键拍餐记录）
  openCamera(autoSend = false) {
    // 创建带 capture 属性的临时 input
    const camInput = document.createElement('input');
    camInput.type = 'file';
    camInput.accept = 'image/*';
    camInput.capture = 'environment'; // 调用后置摄像头
    camInput.style.display = 'none';
    document.body.appendChild(camInput);

    camInput.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length > 0) {
        try {
          const base64 = await this.dietRecorder.processImage(files[0]);
          this.pendingPhotos.push(base64);
          this.showPhotoPreview(this.pendingPhotos);
          if (autoSend) {
            const input = document.getElementById('messageInput');
            if (!input.value.trim()) {
              input.value = '帮我记录这餐饮食 📸';
              this.autoResize(input);
            }
            this.sendMessage();
          }
        } catch (err) {
          console.error('Camera capture error:', err);
          if (autoSend) this.showToast('拍照失败', '未能获取照片，请重试', 'error');
        }
      }
      camInput.remove();
    });

    camInput.click();
  }

  // ===== 照片上传（支持多张）=====
  async handlePhotoUpload(event) {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    for (const file of files) {
      try {
        const base64 = await this.dietRecorder.processImage(file);
        this.pendingPhotos.push(base64);
      } catch (err) {
        console.error('Photo upload error:', err);
      }
    }
    this.showPhotoPreview(this.pendingPhotos);
    event.target.value = '';
  }

  // ===== 示例照片 =====
  renderSamplePhotos() {
    const container = document.getElementById('samplePhotos');
    container.innerHTML = '';

    this.sampleFoods.forEach(food => {
      const btn = document.createElement('div');
      btn.style.cssText = `
        width:48px;height:48px;border-radius:8px;cursor:pointer;
        background:${food.color}22;border:1px solid ${food.color}44;
        display:flex;align-items:center;justify-content:center;
        color:${food.color};
        transition:all 0.15s;
      `;
      btn.innerHTML = `<svg style="width:22px;height:22px;"><use href="#${food.icon}"/></svg>`;
      btn.title = `模拟${food.label}拍照`;
      btn.addEventListener('mouseenter', () => {
        btn.style.borderColor = food.color;
        btn.style.background = food.color + '33';
      });
      btn.addEventListener('mouseleave', () => {
        btn.style.borderColor = food.color + '44';
        btn.style.background = food.color + '22';
      });
      btn.addEventListener('click', () => {
        this.pendingPhotos = [this.generatePlaceholderImage(food.color, food.label)];
        this.showPhotoPreview(this.pendingPhotos);

        const input = document.getElementById('messageInput');
        input.value = food.text;
        input.focus();
        this.autoResize(input);
      });
      container.appendChild(btn);
    });
  }

  // 生成占位图片（canvas 转 base64）
  generatePlaceholderImage(color, label) {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');

    // 背景
    const gradient = ctx.createLinearGradient(0, 0, 400, 300);
    gradient.addColorStop(0, color + '40');
    gradient.addColorStop(1, color + '20');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 400, 300);

    // 边框
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 4]);
    ctx.strokeRect(10, 10, 380, 280);

    // 文字
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, 200, 160);
    ctx.font = '14px sans-serif';
    ctx.fillStyle = color + 'aa';
    ctx.fillText('模拟食物照片', 200, 190);

    return canvas.toDataURL('image/jpeg', 0.7);
  }

  // ===== 照片预览（支持多张）=====
  showPhotoPreview(photos) {
    const container = document.getElementById('photoPreview');
    container.innerHTML = '';

    const list = Array.isArray(photos) ? photos : [photos];
    list.forEach((base64, idx) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'photo-preview';

      const img = document.createElement('img');
      img.src = base64;

      const removeBtn = document.createElement('button');
      removeBtn.className = 'remove';
      removeBtn.textContent = '×';
      removeBtn.addEventListener('click', () => {
        this.pendingPhotos.splice(idx, 1);
        this.showPhotoPreview(this.pendingPhotos);
      });

      wrapper.appendChild(img);
      wrapper.appendChild(removeBtn);
      container.appendChild(wrapper);
    });

    // 多张时显示计数提示
    if (list.length > 1) {
      const count = document.createElement('span');
      count.style.cssText = 'font-size:11px;color:var(--text2);margin-left:4px;white-space:nowrap;';
      count.textContent = `${list.length} 张`;
      container.appendChild(count);
    }
  }

  clearPhotoPreview() {
    document.getElementById('photoPreview').innerHTML = '';
  }

  // ===== 消息渲染 =====
  addMessage(role, text, imageUrl = null, toolCalls = null, nutritionProgress = null) {
    const container = document.getElementById('chatMessages');
    const empty = container.querySelector('.empty-chat');
    if (empty) empty.remove();

    if (role === 'user' && imageUrl) {
      // 图片消息(支持单张或多张)
      const imgs = Array.isArray(imageUrl) ? imageUrl : [imageUrl];
      const imgDiv = document.createElement('div');
      imgDiv.className = 'message image';
      imgDiv.style.alignSelf = 'flex-end';
      imgDiv.style.display = 'flex';
      imgDiv.style.flexWrap = 'wrap';
      imgDiv.style.gap = '4px';
      imgDiv.style.maxWidth = '320px';
      imgs.forEach(src => {
        const img = document.createElement('img');
        img.src = src;
        img.style.maxWidth = imgs.length > 1 ? '150px' : '220px';
        img.style.borderRadius = '8px';
        imgDiv.appendChild(img);
      });
      container.appendChild(imgDiv);

      if (text) {
        const textDiv = document.createElement('div');
        textDiv.className = 'message user';
        textDiv.innerHTML = this.formatMarkdown(text);
        container.appendChild(textDiv);
      }
    } else {
      const div = document.createElement('div');
      div.className = `message ${role}`;
      div.innerHTML = this.formatMarkdown(text, { mealCards: role === 'assistant' });

      // system 消息居中显示
      if (role === 'system') {
        div.style.alignSelf = 'center';
        div.style.maxWidth = '85%';
      }

      // 添加工具调用徽章
      if (toolCalls && toolCalls.length > 0) {
        const badges = document.createElement('div');
        badges.className = 'tool-badges';
        toolCalls.forEach(tc => {
          const badge = document.createElement('span');
          const toolType = tc.tool || '';
          badge.className = `tool-badge ${toolType}`;
          badge.innerHTML = `${this.getToolIcon(tc.tool)} ${tc.displayName || tc.tool}`;
          badges.appendChild(badge);
        });
        div.appendChild(badges);
      }

      if (role === 'assistant' && nutritionProgress) {
        div.insertAdjacentHTML('beforeend', renderNutritionProgress(nutritionProgress));
      }
      container.appendChild(div);
    }

    container.scrollTop = container.scrollHeight;
  }

  showTyping() {
    if (document.getElementById('typingIndicator')) return;
    const container = document.getElementById('chatMessages');
    const div = document.createElement('div');
    div.className = 'typing';
    div.id = 'typingIndicator';
    div.setAttribute('role', 'status');
    div.innerHTML = '<span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="typing-wait">准备回复</span>';
    container.appendChild(div);
    this._showReqStatus();
    container.scrollTop = container.scrollHeight;
  }

  hideTyping() {
    const typing = document.getElementById('typingIndicator');
    if (typing) typing.remove();
  }

  // ===== 渲染历史对话（重启恢复用）=====
  renderChatHistory(history) {
    const container = document.getElementById('chatMessages');
    container.innerHTML = '';

    for (const msg of history) {
      if (msg.role === 'user') {
        // 新格式：content 为纯文本, _displayPhotos 存图片
        if (msg._displayPhotos && msg._displayPhotos.length > 0) {
          // 显示纯文本（去掉 [图片已识别...] 标记，只显示原文）
          const displayText = (msg.content || '').split('\n[图片已识别')[0].split('\n[图片消息]')[0];
          this.addMessage('user', displayText, msg._displayPhotos);
        } else if (Array.isArray(msg.content)) {
          // 旧格式兼容：content 数组含 image_url
          const textPart = msg.content.find(c => c.type === 'text');
          const imgParts = msg.content.filter(c => c.type === 'image_url');
          const imgs = imgParts.map(p => p.image_url.url);
          const text = textPart ? textPart.text : '';
          this.addMessage('user', text, imgs);
        } else {
          this.addMessage('user', msg.content);
        }
      } else if (msg.role === 'assistant') {
        this.addMessage('assistant', formatSavedTextQuestion(msg.content), null, null, msg._nutritionProgress);
      } else if (msg.role === 'system') {
        this.addMessage('system', msg.content);
      }
    }
  }

  showWelcome({ name = '', details = '' } = {}) {
    const container = document.getElementById('chatMessages');
    if (container.children.length > 0) return;
    const welcome = document.getElementById('chatWelcomeTemplate').content.cloneNode(true);
    if (name) welcome.querySelector('h1').textContent = `${name}，今天想记点什么？`;
    if (details) {
      const goal = welcome.querySelector('.chat-welcome-goal');
      goal.textContent = details;
      goal.hidden = false;
    }
    container.appendChild(welcome);
  }

  // ===== 工具日志渲染 =====
  renderToolLog(toolCalls) {
    const container = document.getElementById('toolLog');
    const empty = container.querySelector('.tool-log-empty');
    if (empty) empty.remove();

    toolCalls.forEach(tc => {
      const entry = document.createElement('div');
      entry.className = 'tool-log-entry';

      const toolType = tc.tool || '';
      const icon = this.getToolIcon(tc.tool);

      entry.innerHTML = `
        <div class="tool-name ${toolType}">${icon} ${tc.tool}</div>
        <div class="tool-args">${this.formatArgs(tc.args)}</div>
        <div class="tool-result">${this.escapeHtml(tc.resultPreview || tc.result || '')}</div>
      `;
      container.appendChild(entry);
    });

    container.scrollTop = container.scrollHeight;
  }

  // ===== 文件树渲染 =====
  async renderFileTree() {
    const container = document.getElementById('fileTree');
    const tree = await this.fm.getFileTree();
    const files = await this.fm.listFiles();

    document.getElementById('fileCount').textContent = files.length;

    container.innerHTML = '';
    this._renderTreeNode(tree, container, '');
  }

  _renderTreeNode(node, parent, basePath) {
    if (node.type === 'dir') {
      // 目录
      const dirDiv = document.createElement('div');
      dirDiv.className = 'file-item dir';
      dirDiv.innerHTML = `<span class="icon"><svg><use href="#icon-folder"/></svg></span><span class="name">${node.name}</span>`;
      parent.appendChild(dirDiv);

      const childrenDiv = document.createElement('div');
      childrenDiv.className = 'file-children';
      parent.appendChild(childrenDiv);

      const sortedChildren = Object.values(node.children).sort((a, b) => {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
        return a.path?.localeCompare(b.path) || 0;
      });

      sortedChildren.forEach(child => {
        this._renderTreeNode(child, childrenDiv, basePath);
      });
    } else {
      // 文件
      const fileDiv = document.createElement('div');
      fileDiv.className = 'file-item';
      const fileName = node.path.split('/').pop();
      const isInjected = ['CLAUDE.md', 'PROFILE.md', 'BODY_METRICS.md'].includes(fileName);
      const isInsight = node.path.startsWith('insights/');
      const isArchive = node.path.startsWith('archive/');
      const iconId = isInsight ? 'icon-chart' : isArchive ? 'icon-archive' : 'icon-file';
      fileDiv.innerHTML = `
        <span class="icon"><svg><use href="#${iconId}"/></svg></span>
        <span class="name">${fileName}</span>
        ${isInjected ? '<span class="badge">固定注入</span>' : ''}
        ${isInsight ? '<span class="badge insight">洞察</span>' : ''}
      `;
      fileDiv.addEventListener('click', () => this.openFileViewer(node.path));
      parent.appendChild(fileDiv);
    }
  }

  async openFileViewer(path) {
    const content = await this.fm.readFile(path);
    document.getElementById('viewerTitle').textContent = path;
    const viewer = document.getElementById('viewerContent');
    if (path === LEARNED_HABITS_PATH) viewer.innerHTML = renderLearnedHabits(content, this.chatManager.currentDate);
    else if (path.endsWith('.md')) viewer.innerHTML = mdToHtml(content || '');
    else viewer.innerHTML = `<pre class="md-code">${escapeHtml(content || '(文件为空)')}</pre>`;
    document.getElementById('fileViewer').classList.add('show');
  }

  // ===== 记忆面板 =====
  async showMemory() {
    const overlay = document.getElementById('memoryOverlay');
    const tabsContainer = document.getElementById('memoryTabs');
    const contentContainer = document.getElementById('memoryContent');

    const files = await this.fm.listFiles();

    // 按类别分组，定义展示顺序和标签
    const groups = [
      { label: '我的档案', paths: ['PROFILE.md', 'BODY_METRICS.md'] },
      { label: 'AI 学到的习惯', paths: [LEARNED_HABITS_PATH] },
      { label: '过敏与忌口', paths: ['rules/allergies.md'] },
      { label: '饮食偏好', paths: ['rules/preferences.md'] },
      { label: '食物种类', paths: ['rules/food-types.md'] },
      { label: '运动情况', paths: ['rules/exercise.md'] },
      { label: 'AI 指令', paths: ['CLAUDE.md'] },
    ];

    // 动态添加饮食记录和对话摘要
    const dietFiles = files.filter(f => f.path.startsWith('diet/')).sort((a, b) => b.path.localeCompare(a.path));
    const chatFiles = files.filter(f => f.path.startsWith('chat/')).sort((a, b) => b.path.localeCompare(a.path));
    const exerciseFiles = files.filter(f => f.path.startsWith('exercise/')).sort((a, b) => b.path.localeCompare(a.path));
    const insightFiles = files.filter(f => /^(insights|weekly)\//.test(f.path)).sort((a, b) => b.path.localeCompare(a.path));

    if (dietFiles.length > 0) groups.push({ label: '饮食记录', files: dietFiles });
    if (chatFiles.length > 0) groups.push({ label: '对话摘要', files: chatFiles });
    if (exerciseFiles.length > 0) groups.push({ label: '运动记录', files: exerciseFiles });
    if (insightFiles.length > 0) groups.push({ label: '洞察报告', files: insightFiles });

    // 构建标签
    tabsContainer.innerHTML = '';
    groups.forEach((g, idx) => {
      const tab = document.createElement('button');
      tab.className = 'memory-tab' + (idx === 0 ? ' active' : '');
      tab.textContent = g.label;
      tab.addEventListener('click', async () => {
        tabsContainer.querySelectorAll('.memory-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        await this._renderMemoryGroup(g, contentContainer);
      });
      tabsContainer.appendChild(tab);
    });

    // 默认显示第一个
    if (groups.length > 0) {
      await this._renderMemoryGroup(groups[0], contentContainer);
    }

    overlay.classList.add('show');
  }

  async _renderMemoryGroup(group, container) {
    container.innerHTML = '';
    const allFiles = await this.fm.listFiles();

    const paths = group.files ? group.files.map(f => f.path) : group.paths;
    const existing = paths.filter(p => allFiles.some(f => f.path === p));

    if (existing.length === 0) {
      container.innerHTML = '<div class="memory-empty">还没有内容，多用几天就有了 🌱</div>';
      return;
    }

    // 判断是否为日期类文件（diet/ 或 chat/ 或 insights/）
    const isDateGroup = existing.every(p => /^(\w+\/\d{4}-\d{2}-\d{2}|insights\/)/.test(p));

    for (let i = 0; i < existing.length; i++) {
      const path = existing[i];
      const content = await this.fm.readFile(path);

      if (isDateGroup) {
        // 日期类：用卡片式时间线展示
        const card = document.createElement('div');
        card.className = 'memory-day-card';

        // 提取日期和类型作为标题
        const dateMatch = path.match(/(\d{4}-\d{2}-\d{2})/);
        const dateLabel = dateMatch ? this._formatDateLabel(dateMatch[1]) : path;
        const typeLabel = path.startsWith('diet/') ? '饮食记录' 
                        : path.startsWith('chat/') ? '对话摘要'
                        : path.startsWith('insights/') ? '洞察报告' : '';

        // 星期
        let weekLabel = '';
        if (dateMatch) {
          const d = new Date(dateMatch[1] + 'T00:00:00');
          weekLabel = '星期' + ['日','一','二','三','四','五','六'][d.getDay()];
        }

        card.innerHTML = `
          <div class="memory-day-header">
            <span class="memory-day-date">${dateLabel}</span>
            ${weekLabel ? `<span class="memory-day-week">${weekLabel}</span>` : ''}
            ${typeLabel ? `<span class="memory-day-type">${typeLabel}</span>` : ''}
          </div>
          <div class="memory-day-body">${this.formatMarkdown(content || '(空文件)')}</div>
        `;
        container.appendChild(card);
      } else {
        // 非日期类：Markdown 渲染
        if (existing.length > 1) {
          const label = document.createElement('div');
          label.className = 'memory-section-label';
          label.textContent = path;
          container.appendChild(label);
        }
        const div = document.createElement('div');
        div.className = 'memory-md-content';
        div.innerHTML = path === LEARNED_HABITS_PATH
          ? renderLearnedHabits(content, this.chatManager.currentDate)
          : this.formatMarkdown(content || '(空文件)');
        container.appendChild(div);
      }
    }
  }

  // 格式化日期标签：2026-07-05 → 7月5日
  _formatDateLabel(dateStr) {
    const [y, m, d] = dateStr.split('-');
    return `${parseInt(m)}月${parseInt(d)}日`;
  }

  // ===== Auto Dream — 记忆压缩与洞察生成 =====
  async runAutoDream() {
    if (this.isProcessing) return;
    this.setProcessing(true);

    // 显示处理中消息
    this.addMessage('assistant', '**Auto Dream 启动中...**\n\n正在分析你的饮食记录和对话历史，生成洞察报告。');

    try {
      const result = await this.autoDream.run(this.chatManager.currentDate);
      this.onDemandLoader.invalidateIndexCache();

      // 生成结果报告
      let report = '**Auto Dream 完成！**\n\n';

      if (result.weeklyReport && result.weeklyReport.path) {
        report += `**周报已生成**\n- 文件: \`${result.weeklyReport.path}\`\n- 日期范围: ${result.weeklyReport.startDate} ~ ${result.weeklyReport.endDate}\n- 餐次: ${result.weeklyReport.mealCount}\n- 日均热量: ~${result.weeklyReport.avgCalories} kcal\n\n`;
      } else if (result.weeklyReport) {
        report += `周报: ${result.weeklyReport.message}\n\n`;
      }

      if (result.monthlyReport && result.monthlyReport.path) {
        report += `**月报已生成**\n- 文件: \`${result.monthlyReport.path}\`\n- 月份: ${result.monthlyReport.month}\n- 餐次: ${result.monthlyReport.mealCount}\n- 日均热量: ~${result.monthlyReport.avgCalories} kcal\n\n`;
      } else if (result.monthlyReport) {
        report += `月报: ${result.monthlyReport.message}\n\n`;
      }

      if (result.patterns && result.patterns.path) {
        report += `**模式分析已生成**\n- 文件: \`${result.patterns.path}\`\n- 发现模式: ${result.patterns.patternsFound} 个\n\n`;
        if (result.patterns.patterns.length > 0) {
          report += `**发现的模式**:\n`;
          for (const p of result.patterns.patterns.slice(0, 3)) {
            report += `- **${p.title}**: ${p.detail}\n`;
          }
          report += '\n';
        }
      } else if (result.patterns) {
        report += `模式分析: ${result.patterns.message}\n\n`;
      }

      report += `INDEX.md 已更新`;

      this.addMessage('assistant', report);
      this.chatManager.addAssistantMessage(report);

      // 更新文件树和上下文
      await this.renderFileTree();
      this.updateContextInfo();
    } catch (err) {
      this.addMessage('assistant', `Auto Dream 出错了：${err.message}`);
    }

    this.setProcessing(false);
  }

  // ===== 重建 INDEX.md =====
  async rebuildIndex() {
    if (this.isProcessing) return;

    try {
      const result = await this.indexManager.rebuildIndex();
      this.onDemandLoader?.invalidateIndexCache();
      this.addMessage('assistant', `**INDEX.md 已重建**\n\n- 总文件: ${result.totalFiles}\n- 饮食记录: ${result.dietCount}\n- 对话摘要: ${result.chatCount}\n- 洞察报告: ${result.insightsCount}\n- 行数: ${result.lineCount} / 200`);
      await this.renderFileTree();
    } catch (err) {
      this.addMessage('assistant', `重建索引出错：${err.message}`);
    }
  }

  // ===== 刷新习惯总结 =====
  async refreshHabits() {
    if (this.isProcessing) return;

    this.setProcessing(true);
    this.showProgress('正在刷新习惯总结', '读取近 21 天对话记录...');
    document.getElementById('manualHabitTrace').hidden = false;

    try {
      const result = await this.profileLearner.refreshHabits(21, this.chatManager.currentDate, {
        onProgress: progress => {
          if (progress.phase === 'scan') this._habitRequestTraces = [];
          if (progress.phase === 'transport') { this._recordHabitTrace(progress); return; }
          this._manualHabitProgress = progress;
          this._refreshHabitProgressDisplay();
        },
      });

      if (result.busy) {
        this.showToast('习惯刷新进行中', result.summary, 'info');
      } else if (result.success) {
        this.addMessage('assistant', result.summary);
        await this.renderFileTree();
        this.showToast('习惯复核完成', result.summary, 'success');
      } else {
        this.addMessage('assistant', `**刷新失败**\n\n${result.summary}`);
        this.showToast('刷新失败', result.summary, 'error');
      }
    } catch (err) {
      this.addMessage('assistant', `刷新习惯总结出错：${err.message}`);
      this.showToast('刷新出错', err.message, 'error');
    } finally {
      this._manualHabitProgress = null;
      this._refreshHabitProgressDisplay();
      document.getElementById('manualHabitTrace').hidden = true;
      this.hideProgress();
      this.setProcessing(false);
    }
  }

  // ===== 自动上下文压缩 =====
  async _autoCompact() {
    try {
      const result = await this.chatManager.compactHistory(this.llmService);

      if (result.compacted) {
        this.addMessage('system', `**上下文已自动压缩**\n\n- 压缩消息: ${result.oldMessageCount} → 1 条摘要\n- 保留最近: ${result.keptMessageCount} 条\n- 节省 Token: ~${result.savedTokens}\n- 压缩次数: #${result.compactCount}`);
      }
    } catch (err) {
      console.error('Auto compact failed:', err);
    }
  }

  // ===== 模拟次日 =====
  _onDailySummarySaved(summary) {
    if (!summary) return;
    this.onDemandLoader.invalidateIndexCache();
    if (summary.preferencesChanged) this.llmService._invalidatePrefixCache(PREFERENCES_PATH);
  }

  async advanceDay() {
    if (this.isProcessing) {
      this.showToast('等本轮对话结束后再切换日期', '', 'info');
      return;
    }
    // 传入 profileLearner,在清空历史前学习当日对话
    await this._withLiveChat(async () => {
      await this.chatManager.advanceDay(this.profileLearner, this.llm, summary => this._onDailySummarySaved(summary));
      await this.chatManager.saveHistory();
    });
    this.updateDateBadge();

    // 重建 INDEX.md（包含新的对话摘要）
    try {
      await this.indexManager.rebuildIndex();
      this.onDemandLoader?.invalidateIndexCache();
    } catch (e) {
      console.error('Index rebuild failed:', e);
    }

    // 清空聊天
    document.getElementById('chatMessages').innerHTML = '';

    // 清空工具日志
    document.getElementById('toolLog').innerHTML = '<div class="tool-log-empty">暂无工具调用</div>';

    await this.renderFileTree();
    this.updateContextInfo();

    // 显示跨天提示 + 学习结果 + 习惯打卡
    const learnResult = this.chatManager._lastLearnResult;
    let msg = `已经是新的一天了！当前日期：**${this.chatManager.currentDate}**\n\n`;

    // 生成习惯打卡问候(基于学习档案)
    let habitCheckin = null;
    try {
      habitCheckin = await this.profileLearner.generateHabitCheckin(this.chatManager.currentDate);
    } catch (e) {
      console.error('[HabitCheckin] 生成失败:', e.message);
    }

    if (learnResult && learnResult.learned) {
      msg += `🧠 ${learnResult.summary}\n\n`;
    }

    if (habitCheckin) {
      msg += `---\n\n${habitCheckin}`;
    } else {
      msg += `试试问我"昨天吃了什么"？`;
    }
    this.addMessage('assistant', msg);
  }

  // ===== 首次使用引导 =====
  async showOnboarding() {
    const profile = await this.showResetModal(true);
    if (!profile) {
      // 用户跳过引导 → 用默认档案，标记已引导
      await this.fm.markOnboarded();
      this.showWelcome();
    } else await this.performOnboarding(profile);
    this._dailyAdviceReady = true;
    void this._refreshDailyAdvice();
  }

  async performOnboarding(profile) {
    // 不清空数据（首次使用时 loadDefaults 已加载默认文件）
    // 直接覆盖写入个性化的 PROFILE.md 和 BODY_METRICS.md

    // 计算 BMI 和基础代谢（Mifflin-St Jeor）
    const bmi = (profile.weight / Math.pow(profile.height / 100, 2)).toFixed(1);
    const bmr = estimateRestingCalories(profile.weight, profile.height, profile.age, profile.gender === '男');

    // 写入个性化 PROFILE.md
    const allergyLine = profile.allergy
      ? profile.allergy.split(/[,，]/).map(s => s.trim()).filter(Boolean).map(s => `- ${s}`).join('\n')
      : '- 无';
    const dietLines = profile.diet
      ? profile.diet.split(/[,，]/).map(s => s.trim()).filter(Boolean).map(s => `- ${s}`).join('\n')
      : '- 无特殊偏好';
    const exerciseLine = profile.exercise || '暂无规律运动';

    const profileMd = `---
updated: ${profile.startDate}
version: 1
---

# 用户档案

## 基础信息
- 昵称: ${profile.name || '（未填）'}
- 性别: ${profile.gender}
- 年龄: ${profile.age}
- 身高: ${profile.height}cm
- 初始体重: ${profile.weight}kg
- 目标体重: ${profile.goalWeight}kg
- 目标日期: ${profile.goalDate}

## 过敏与忌口
${allergyLine}

## 饮食偏好
${dietLines}

## 运动情况
- ${exerciseLine}`;

    await this.fm.writeFile('PROFILE.md', profileMd);

    // 写入个性化 BODY_METRICS.md
    const bodyMd = `---
updated: ${profile.startDate}
---

# 身体指标追踪

## 最新数据
- 日期: ${profile.startDate}
- 体重: ${profile.weight.toFixed(1)}kg
- BMI: ${bmi}
- 体脂率: 待测量
- 基础代谢: ~${bmr} kcal

## 体重趋势
| 日期 | 体重 | 变化 |
|------|------|------|
| ${profile.startDate.slice(5)} | ${profile.weight.toFixed(1)} | - |

## 阶段判断
初始记录日，尚未开始减重。目标：${profile.weight.toFixed(1)}kg → ${profile.goalWeight}kg（目标日期 ${profile.goalDate}）。`;

    await this.fm.writeFile('BODY_METRICS.md', bodyMd);

    // 标记已完成引导
    await this.fm.markOnboarded();

    // 清空对话历史和 UI
    this.chatManager.clearHistory();
    this.chatManager.currentDate = profile.startDate;
    this.updateDateBadge();

    document.getElementById('chatMessages').innerHTML = '';
    document.getElementById('toolLog').innerHTML = '<div class="tool-log-empty">暂无工具调用</div>';

    await this.renderFileTree();
    this.showPersonalizedWelcome(profile, bmi, bmr);
    this.updateContextInfo();
  }

  // ===== 重置数据（引导式：先收集基本信息再重置）=====
  async resetData() {
    const profile = await this.showResetModal();
    if (!profile) return; // 用户取消
    await this.performReset(profile);
  }

  // 弹出引导式信息收集模态框，返回 profile 或 null
  // isOnboarding=true 时为首次引导模式（标题和按钮文案不同）
  showResetModal(isOnboarding = false) {
    return new Promise(resolve => {
      // 移除已存在的模态框
      const old = document.getElementById('resetModal');
      if (old) old.remove();

      const today = this.chatManager._getToday();
      const goalDate = new Date();
      goalDate.setMonth(goalDate.getMonth() + 3);
      const defaultGoal = `${goalDate.getFullYear()}-${String(goalDate.getMonth() + 1).padStart(2, '0')}-${String(goalDate.getDate()).padStart(2, '0')}`;

      const title = isOnboarding ? '欢迎来到轻伴 · 建立你的档案' : '重新开始 · 建立你的档案';
      const subtitle = isOnboarding
        ? '填写基本信息，轻伴会为你建立专属档案，提供更精准的陪伴。'
        : '重置会清除所有记录。先填写基本信息，轻伴会为你建立专属档案。';
      const okText = isOnboarding ? '开始我的减肥之旅' : '重置并建立档案';
      const cancelText = isOnboarding ? '跳过（用默认档案）' : '取消';

      const modal = document.createElement('div');
      modal.id = 'resetModal';
      modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;';
      modal.innerHTML = `
        <div style="background:var(--bg1);border:1px solid var(--border);border-radius:12px;width:100%;max-width:460px;max-height:90vh;overflow-y:auto;padding:24px;box-shadow:0 20px 60px rgba(0,0,0,0.3);">
          <div style="margin-bottom:16px;">
            <div style="font-size:16px;font-weight:600;color:var(--text1);margin-bottom:4px;">${title}</div>
            <div style="font-size:12px;color:var(--text2);">${subtitle}</div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <label style="grid-column:1/-1;font-size:12px;color:var(--text2);">昵称（可选）
              <input id="rm_name" type="text" placeholder="如：小明" style="width:100%;margin-top:4px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text1);font-size:13px;box-sizing:border-box;">
            </label>

            <label style="font-size:12px;color:var(--text2);">性别
              <select id="rm_gender" style="width:100%;margin-top:4px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text1);font-size:13px;box-sizing:border-box;">
                <option value="男">男</option>
                <option value="女">女</option>
              </select>
            </label>

            <label style="font-size:12px;color:var(--text2);">年龄
              <input id="rm_age" type="number" value="28" min="10" max="100" style="width:100%;margin-top:4px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text1);font-size:13px;box-sizing:border-box;">
            </label>

            <label style="font-size:12px;color:var(--text2);">身高 (cm)
              <input id="rm_height" type="number" value="175" min="100" max="250" style="width:100%;margin-top:4px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text1);font-size:13px;box-sizing:border-box;">
            </label>

            <label style="font-size:12px;color:var(--text2);">当前体重 (kg)
              <input id="rm_weight" type="number" value="82" step="0.1" min="30" max="300" style="width:100%;margin-top:4px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text1);font-size:13px;box-sizing:border-box;">
            </label>

            <label style="font-size:12px;color:var(--text2);">目标体重 (kg)
              <input id="rm_goalWeight" type="number" value="72" step="0.1" min="30" max="300" style="width:100%;margin-top:4px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text1);font-size:13px;box-sizing:border-box;">
            </label>

            <label style="font-size:12px;color:var(--text2);">目标日期
              <input id="rm_goalDate" type="date" value="${defaultGoal}" style="width:100%;margin-top:4px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text1);font-size:13px;box-sizing:border-box;">
            </label>

            <label style="grid-column:1/-1;font-size:12px;color:var(--text2);">过敏与忌口（可选，逗号分隔）
              <input id="rm_allergy" type="text" placeholder="如：花生，不吃内脏" style="width:100%;margin-top:4px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text1);font-size:13px;box-sizing:border-box;">
            </label>

            <label style="grid-column:1/-1;font-size:12px;color:var(--text2);">饮食偏好（可选）
              <input id="rm_diet" type="text" placeholder="如：偏辣，喜欢湘菜，不喝含糖饮料" style="width:100%;margin-top:4px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text1);font-size:13px;box-sizing:border-box;">
            </label>

            <label style="grid-column:1/-1;font-size:12px;color:var(--text2);">运动情况（可选）
              <input id="rm_exercise" type="text" placeholder="如：每周跑步3次，每次5km" style="width:100%;margin-top:4px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text1);font-size:13px;box-sizing:border-box;">
            </label>
          </div>

          <div style="display:flex;gap:8px;margin-top:20px;">
            <button id="rm_cancel" style="flex:1;padding:10px;border:1px solid var(--border);border-radius:6px;background:transparent;color:var(--text2);font-size:13px;cursor:pointer;">${cancelText}</button>
            <button id="rm_ok" style="flex:1;padding:10px;border:none;border-radius:6px;background:var(--accent);color:#fff;font-size:13px;cursor:pointer;font-weight:500;">${okText}</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      const close = (val) => { modal.remove(); resolve(val); };

      modal.querySelector('#rm_cancel').onclick = () => close(null);
      modal.onclick = (e) => { if (e.target === modal) close(null); };

      modal.querySelector('#rm_ok').onclick = () => {
        const profile = {
          name: modal.querySelector('#rm_name').value.trim(),
          gender: modal.querySelector('#rm_gender').value,
          age: parseInt(modal.querySelector('#rm_age').value) || 28,
          height: parseFloat(modal.querySelector('#rm_height').value) || 175,
          weight: parseFloat(modal.querySelector('#rm_weight').value) || 82,
          goalWeight: parseFloat(modal.querySelector('#rm_goalWeight').value) || 72,
          goalDate: modal.querySelector('#rm_goalDate').value || defaultGoal,
          allergy: modal.querySelector('#rm_allergy').value.trim(),
          diet: modal.querySelector('#rm_diet').value.trim(),
          exercise: modal.querySelector('#rm_exercise').value.trim(),
          startDate: today
        };
        close(profile);
      };
    });
  }

  // 实际执行重置：清空 → 写入个性化档案 → 清历史 → 欢迎语
  async performReset(profile) {
    await this.fm.clearAll();

    // 计算 BMI 和基础代谢（Mifflin-St Jeor）
    const bmi = (profile.weight / Math.pow(profile.height / 100, 2)).toFixed(1);
    const bmr = estimateRestingCalories(profile.weight, profile.height, profile.age, profile.gender === '男');

    // 写入个性化 PROFILE.md
    const allergyLine = profile.allergy
      ? profile.allergy.split(/[,，]/).map(s => s.trim()).filter(Boolean).map(s => `- ${s}`).join('\n')
      : '- 无';
    const dietLines = profile.diet
      ? profile.diet.split(/[,，]/).map(s => s.trim()).filter(Boolean).map(s => `- ${s}`).join('\n')
      : '- 无特殊偏好';
    const exerciseLine = profile.exercise || '暂无规律运动';

    const profileMd = `---
updated: ${profile.startDate}
version: 1
---

# 用户档案

## 基础信息
- 昵称: ${profile.name || '（未填）'}
- 性别: ${profile.gender}
- 年龄: ${profile.age}
- 身高: ${profile.height}cm
- 初始体重: ${profile.weight}kg
- 目标体重: ${profile.goalWeight}kg
- 目标日期: ${profile.goalDate}

## 过敏与忌口
${allergyLine}

## 饮食偏好
${dietLines}

## 运动情况
- ${exerciseLine}`;

    await this.fm.writeFile('PROFILE.md', profileMd);

    // 写入个性化 BODY_METRICS.md
    const bodyMd = `---
updated: ${profile.startDate}
---

# 身体指标追踪

## 最新数据
- 日期: ${profile.startDate}
- 体重: ${profile.weight.toFixed(1)}kg
- BMI: ${bmi}
- 体脂率: 待测量
- 基础代谢: ~${bmr} kcal

## 体重趋势
| 日期 | 体重 | 变化 |
|------|------|------|
| ${profile.startDate.slice(5)} | ${profile.weight.toFixed(1)} | - |

## 阶段判断
初始记录日，尚未开始减重。目标：${profile.weight.toFixed(1)}kg → ${profile.goalWeight}kg（目标日期 ${profile.goalDate}）。`;

    await this.fm.writeFile('BODY_METRICS.md', bodyMd);

    // 加载其余默认文件（CLAUDE.md, rules/, etc.）— 但跳过已写入的两个
    await this.fm.loadDefaults();
    // loadDefaults 会因已有文件而跳过，需确保 PROFILE/BODY_METRICS 用我们的版本
    await this.fm.writeFile('PROFILE.md', profileMd);
    await this.fm.writeFile('BODY_METRICS.md', bodyMd);

    // 清空对话与 UI
    this.chatManager.clearHistory();
    this.chatManager.currentDate = profile.startDate;
    this.updateDateBadge();

    document.getElementById('chatMessages').innerHTML = '';
    document.getElementById('toolLog').innerHTML = '<div class="tool-log-empty">暂无工具调用</div>';

    await this.renderFileTree();
    this.showPersonalizedWelcome(profile, bmi, bmr);
    this.updateContextInfo();
  }

  // 个性化欢迎语
  showPersonalizedWelcome(p, bmi, bmr) {
    this.showWelcome({
      name: p.name,
      details: `${p.weight} → ${p.goalWeight} kg · 目标日期 ${p.goalDate}\nBMI ${bmi} · 基础代谢约 ${bmr} kcal`
    });
  }

  // ===== 上下文信息 =====
  updateContextInfo() {
    const info = this.chatManager.getContextInfo();
    const grid = document.getElementById('contextGrid');

    grid.innerHTML = `
      <div class="context-item">
        <span class="label">日期</span>
        <span class="value">${info.currentDate}</span>
      </div>
      <div class="context-item">
        <span class="label">消息数</span>
        <span class="value">${info.messageCount}</span>
      </div>
      <div class="context-item">
        <span class="label">用户消息</span>
        <span class="value">${info.userMsgCount}</span>
      </div>
      <div class="context-item">
        <span class="label">AI回复</span>
        <span class="value">${info.assistantMsgCount}</span>
      </div>
      <div class="context-item" style="grid-column:1/-1;">
        <span class="label">估算 Token</span>
        <span class="value">~${info.estimatedTokens}</span>
      </div>
      <div class="context-item" style="grid-column:1/-1;">
        <span class="label">上下文策略</span>
        <span class="value">同日完整保留 · 跨天自动归档</span>
      </div>
    `;
  }

  updateDateBadge() {
    document.getElementById('dateBadge').textContent = this.chatManager.currentDate;
    // 更新菜单中的版本号显示
    const mv = document.getElementById('menuVersion');
    if (mv) mv.textContent = `v${APP_VERSION}`;
  }

  // ===== 日历功能 =====

  _calendarMonth = new Date(); // 当前查看的月份

  async showCalendar() {
    this._calendarMonth = new Date();
    document.getElementById('calendarOverlay').style.display = 'flex';
    await this._renderCalendar();
  }

  async _calendarNav(delta) {
    this._calendarMonth.setMonth(this._calendarMonth.getMonth() + delta);
    await this._renderCalendar();
  }

  async _renderCalendar() {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
    const viewDate = this._calendarMonth;
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();

    const monthNames = ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'];
    document.getElementById('calMonthLabel').textContent = `${year}年 ${monthNames[month]}`;

    // 获取该月所有文件
    const allFiles = await this.fm.listFiles();
    const fileDates = {}; // { '2026-07-14': { chat: true, diet: true } }
    for (const f of allFiles) {
      const fp = f.path || f;
      const m = fp.match(/^(?:chat|diet)\/(\d{4}-\d{2}-\d{2})\.md$/);
      if (m) {
        const d = m[1];
        if (!fileDates[d]) fileDates[d] = { chat: false, diet: false };
        if (fp.startsWith('chat/')) fileDates[d].chat = true;
        if (fp.startsWith('diet/')) fileDates[d].diet = true;
      }
    }

    const grid = document.getElementById('calendarGrid');
    grid.innerHTML = '';

    // 星期标题
    ['日','一','二','三','四','五','六'].forEach(d => {
      const head = document.createElement('div');
      head.className = 'cal-head';
      head.textContent = d;
      grid.appendChild(head);
    });

    // 计算第一天是星期几
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    // 填充空白
    for (let i = 0; i < firstDay; i++) {
      const empty = document.createElement('div');
      grid.appendChild(empty);
    }

    // 填充日期
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      const cell = document.createElement('div');
      cell.className = 'cal-day';
      cell.textContent = d;

      const data = fileDates[dateStr];
      if (data) {
        cell.classList.add('has-data');
        if (data.chat && data.diet) {
          cell.innerHTML += '<span class="cal-dot both"></span>';
        } else if (data.chat) {
          cell.innerHTML += '<span class="cal-dot chat"></span>';
        } else if (data.diet) {
          cell.innerHTML += '<span class="cal-dot diet"></span>';
        }
        cell.addEventListener('click', () => this._showDayHistory(dateStr));
      }

      if (dateStr === todayStr) {
        cell.classList.add('today');
      }

      grid.appendChild(cell);
    }
  }

  async _showDayHistory(dateStr) {
    document.getElementById('calendarOverlay').style.display = 'none';
    document.getElementById('historyOverlay').style.display = 'flex';
    document.getElementById('historyTitle').textContent = `${dateStr} 历史记录`;
    document.getElementById('historyContent').innerHTML = '<div style="text-align:center;color:var(--muted);padding:20px;">加载中...</div>';

    const chatFile = await this.fm.readFile(`chat/${dateStr}.md`);
    const dietFile = await this.fm.readFile(`diet/${dateStr}.md`);

    let html = '';

    if (dietFile) {
      html += `<div style="margin-bottom:12px;">
        <div style="font-size:12px;color:var(--accent);margin-bottom:4px;">饮食记录</div>
        <div style="background:var(--bg3);border-radius:8px;padding:10px;font-size:13px;white-space:pre-wrap;line-height:1.6;">${this.formatMarkdown(dietFile)}</div>
      </div>`;
    }

    if (chatFile) {
      html += `<div style="margin-bottom:12px;">
        <div style="font-size:12px;color:var(--accent);margin-bottom:4px;">对话摘要</div>
        <div style="background:var(--bg3);border-radius:8px;padding:10px;font-size:13px;line-height:1.6;">${this.formatMarkdown(chatFile)}</div>
      </div>`;
    }

    if (!html) {
      html = '<div style="text-align:center;color:var(--muted);padding:20px;">该日期没有历史记录</div>';
    }

    document.getElementById('historyContent').innerHTML = html;
  }

  // 显示更新日志
  showChangelog() {
    const html = CHANGELOG.map(entry => `
      <div style="margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid var(--border);">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
          <span style="font-weight:700;color:var(--accent);">v${entry.ver}</span>
          <span style="font-size:11px;color:var(--muted);font-family:var(--mono);">${entry.date}</span>
        </div>
        <ul style="margin:0;padding-left:18px;color:var(--muted);">
          ${entry.items.map(item => `<li style="margin-bottom:3px;">${item}</li>`).join('')}
        </ul>
      </div>
    `).join('');

    document.getElementById('changelogContent').innerHTML = html;
    document.getElementById('changelogOverlay').style.display = 'flex';
  }

  // ===== 查看上下文 =====

  async showContext() {
    document.getElementById('contextOverlay').style.display = 'flex';
    const target = document.getElementById('contextContent');
    const request = this.llmService.lastRequest;
    if (!request) {
      target.textContent = '发送一条对话后，这里会显示实际请求的上下文。';
      return;
    }
    const { sources, rounds, tools, conversation } = request;
    const sourceList = sources.map(source =>
      '<li><code>' + escapeHtml(source.path) + '</code>'
      + (source.label ? ' · ' + escapeHtml(source.label)
        : source.experience ? ' · 主动回忆' : source.excerpt ? ' · 片段' : source.index ? ' · 索引' : '') + '</li>').join('');
    const roundRows = rounds.map((round, index) => '<tr><td>' + (index + 1)
      + '</td><td>约 ' + round.estimatedTokens.toLocaleString() + (round.images ? '（另有 ' + round.images + ' 张图）' : '')
      + '</td><td>' + (round.inputTokens?.toLocaleString() ?? '未返回') + '</td></tr>').join('');
    target.innerHTML = [
      '<h3>历史召回</h3>',
      '<p>约 ' + request.recalledTokens.toLocaleString() + ' / ' + request.historyBudget.toLocaleString() + ' tokens'
        + (request.omittedCount ? ' · 省略 ' + request.omittedCount + ' 个相关文件' : '') + '</p>',
      sourceList ? '<ul class="md-list">' + sourceList + '</ul>' : '<p>本轮未附历史文件。</p>',
      '<h3>系统提示词与工具</h3>',
      '<p>系统提示词约 ' + request.systemTokens.toLocaleString() + ' tokens。工具定义 '
        + tools.length + ' 个，共 ' + request.toolSchemaChars.toLocaleString() + ' 字符。</p>',
      '<details><summary>工具名称</summary><p>' + tools.map(escapeHtml).join('、') + '</p></details>',
      '<details><summary>实际系统提示词</summary><pre class="md-code">' + escapeHtml(request.systemPrompt) + '</pre></details>',
      '<details><summary>实际对话消息</summary><pre class="md-code">'
        + escapeHtml(conversation.map(message => '[' + message.role + '] ' + (message.text || '')).join('\n\n')) + '</pre></details>',
      '<h3>各轮输入量</h3>',
      '<table class="md-table"><thead><tr><th>轮次</th><th>本地估算</th><th>模型用量</th></tr></thead><tbody>'
        + roundRows + '</tbody></table>',
    ].join('');
  }

  // ===== 模型设置 =====

  showSettings() {
    const s = window.QINGBAN_SETTINGS || {};
    document.getElementById('setVisionModel').value = s.visionModel || 'k3';
    document.getElementById('setChatModel').value = s.chatModel || 'k3';
    document.getElementById('setSummaryModel').value = s.summaryModel || 'k3';
    document.getElementById('setTemperature').value = s.temperature ?? 0.7;
    document.getElementById('setTemperatureVal').textContent = parseFloat(s.temperature ?? 0.7).toFixed(1);
    document.getElementById('setMaxToolRounds').value = s.maxToolRounds || 5;
    document.getElementById('setMaxOutputTokens').value = s.maxOutputTokens || 32768;
    document.getElementById('setEffortLevel').value = s.effortLevel || 'max';
    document.getElementById('setHabitReasoningEffort').value = s.habitReasoningEffort || 'medium';
    document.getElementById('setHabitReasoningStyle').value = s.habitReasoningStyle || 'auto';
    document.getElementById('setHistoryDays').value = s.historyDays ?? 7;
    document.getElementById('setFileTruncate').value = s.fileTruncate || 800;
    document.getElementById('setApiFormat').value = s.apiFormat || '';
    document.getElementById('setApiBaseURL').value = s.apiBaseURL || '';
    document.getElementById('setApiKey').value = s.apiKey || '';
    document.getElementById('setRequestTimeout').value = s.requestTimeout || 120;
    document.getElementById('setRetryCount').value = s.retryCount ?? 30;
    document.getElementById('setCustomHeaders').value = s.customHeaders || '';
    document.getElementById('setMaxContextTokens').value = s.maxContextTokens || 1048576;
    document.getElementById('settingsOverlay').style.display = 'flex';
  }

  _saveSettings() {
    const old = window.QINGBAN_SETTINGS || {};
    const settings = {
      visionModel: document.getElementById('setVisionModel').value.trim() || 'k3',
      chatModel: document.getElementById('setChatModel').value.trim() || 'k3',
      summaryModel: document.getElementById('setSummaryModel').value.trim() || 'k3',
      temperature: parseFloat(document.getElementById('setTemperature').value),
      maxToolRounds: parseInt(document.getElementById('setMaxToolRounds').value) || 5,
      maxOutputTokens: parseInt(document.getElementById('setMaxOutputTokens').value) || 32768,
      effortLevel: document.getElementById('setEffortLevel').value || 'max',
      habitReasoningEffort: document.getElementById('setHabitReasoningEffort').value || 'medium',
      habitReasoningStyle: document.getElementById('setHabitReasoningStyle').value || 'auto',
      historyDays: parseInt(document.getElementById('setHistoryDays').value) ?? 7,
      fileTruncate: parseInt(document.getElementById('setFileTruncate').value) || 800,
      apiFormat: document.getElementById('setApiFormat').value || '',
      apiBaseURL: document.getElementById('setApiBaseURL').value.trim(),
      apiKey: document.getElementById('setApiKey').value.trim(),
      requestTimeout: parseInt(document.getElementById('setRequestTimeout').value) || 120,
      retryCount: parseInt(document.getElementById('setRetryCount').value) ?? 30,
      customHeaders: document.getElementById('setCustomHeaders').value.trim(),
      maxContextTokens: parseInt(document.getElementById('setMaxContextTokens').value) || 1048576,
      onDemandLoad: old.onDemandLoad ?? true,
      onDemandTokenBudget: old.onDemandTokenBudget || 2000,
      reminders: old.reminders || undefined,
      settlement: old.settlement || undefined
    };

    // 限制范围
    settings.temperature = Math.max(0, Math.min(1, settings.temperature));
    settings.maxToolRounds = Math.max(1, Math.min(20, settings.maxToolRounds));
    settings.maxOutputTokens = Math.max(1024, Math.min(32768, settings.maxOutputTokens));
    settings.historyDays = Math.max(0, Math.min(30, settings.historyDays));
    settings.fileTruncate = Math.max(100, Math.min(5000, settings.fileTruncate));
    settings.requestTimeout = Math.max(10, Math.min(600, settings.requestTimeout));
    settings.retryCount = Math.max(0, Math.min(100, settings.retryCount));
    settings.maxContextTokens = Math.max(4096, Math.min(1048576, settings.maxContextTokens));

    window.QINGBAN_SETTINGS = settings;
    saveSettings(settings);

    // 应用到 LLMService
    if (this.llm) {
      this.llm.maxToolRounds = settings.maxToolRounds;
    }

    document.getElementById('settingsOverlay').style.display = 'none';
    const connInfo = (settings.apiBaseURL || settings.apiKey) ? `\n- 连接: ${settings.apiBaseURL || '默认地址'} (${settings.apiFormat || '默认格式'})` : '';
    this.addMessage('assistant', `设置已保存并生效 ✓\n\n- 视觉模型: \`${settings.visionModel}\`\n- 对话模型: \`${settings.chatModel}\`\n- 摘要模型: \`${settings.summaryModel}\`\n- 温度: ${settings.temperature}\n- 工具轮数: ${settings.maxToolRounds}\n- 输出上限: ${settings.maxOutputTokens} tokens\n- 上下文窗口: ${settings.maxContextTokens} tokens\n- 推理强度: ${settings.effortLevel}\n- 历史天数: ${settings.historyDays}\n- 截断字数: ${settings.fileTruncate}\n- 超时: ${settings.requestTimeout}s / 重试: ${settings.retryCount} 次${connInfo}`);
  }

  _resetSettings() {
    if (!confirm('确定恢复所有设置到默认值吗？')) return;
    localStorage.removeItem('qingban_settings');
    window.QINGBAN_SETTINGS = loadSettings();
    this.showSettings(); // 重新加载显示
  }

  // 应用 Kimi K3 全量预配置
  _applyPresetK3() {
    // 环境自适应：APK 走内置默认（Coding Plan 直连）；浏览器/PWA 必须
    // 直连 Kimi 开放平台 — Coding Plan 地址（api.kimi.com/coding）浏览器 CORS
    // 不通，静态托管的 PWA 也没有本地代理可回退
    const isNative = this._isNativeEnv();
    const model = isNative ? 'k3' : 'kimi-k3';
    const baseURL = isNative ? '' : 'https://api.moonshot.cn';
    const apiFormat = isNative ? '' : 'openai';
    // 填充 UI
    document.getElementById('setVisionModel').value = model;
    document.getElementById('setChatModel').value = model;
    document.getElementById('setSummaryModel').value = model;
    document.getElementById('setTemperature').value = 0.7;
    document.getElementById('setTemperatureVal').textContent = '0.7';
    document.getElementById('setMaxToolRounds').value = 5;
    document.getElementById('setMaxOutputTokens').value = 32768;
    document.getElementById('setEffortLevel').value = 'max';
    document.getElementById('setHistoryDays').value = 7;
    document.getElementById('setFileTruncate').value = 800;
    document.getElementById('setApiFormat').value = apiFormat;
    document.getElementById('setApiBaseURL').value = baseURL;
    document.getElementById('setApiKey').value = '';
    document.getElementById('setRequestTimeout').value = 120;
    document.getElementById('setRetryCount').value = 30;
    document.getElementById('setCustomHeaders').value = '';
    document.getElementById('setMaxContextTokens').value = 1048576;

    // 直接保存
    const old = window.QINGBAN_SETTINGS || {};
    const settings = {
      visionModel: model,
      chatModel: model,
      summaryModel: model,
      temperature: 0.7,
      maxToolRounds: 5,
      maxOutputTokens: 32768,
      maxContextTokens: 1048576,
      effortLevel: 'max',
      habitReasoningEffort: old.habitReasoningEffort || 'medium',
      habitReasoningStyle: old.habitReasoningStyle || 'auto',
      historyDays: 7,
      fileTruncate: 800,
      apiFormat: apiFormat,
      apiBaseURL: baseURL,
      apiKey: '',
      requestTimeout: 120,
      retryCount: 30,
      customHeaders: '',
      onDemandLoad: old.onDemandLoad ?? true,
      onDemandTokenBudget: old.onDemandTokenBudget || 2000,
      reminders: old.reminders || undefined,
      settlement: old.settlement || undefined
    };

    window.QINGBAN_SETTINGS = settings;
    saveSettings(settings);

    if (this.llm) {
      this.llm.maxToolRounds = settings.maxToolRounds;
    }

    document.getElementById('settingsOverlay').style.display = 'none';
    const connNote = isNative
      ? '连接配置已重置为默认（Coding Plan 直连）'
      : `网页直连: \`${baseURL}\`（openai 格式）— 请在「连接配置」填入你的 Kimi 开放平台 API Key 后即可使用`;
    this.addMessage('assistant', `已应用 Kimi K3 全量预配置 ✓\n\n- 视觉/对话/摘要模型: \`${model}\`\n- 上下文窗口: 1M tokens\n- 输出上限: 32768 tokens\n- 推理强度: max\n- 温度: 0.7\n- 工具轮数: 5\n- 历史天数: 7\n- 截断字数: 800\n- ${connNote}`);
  }

  // 注册 send_notification 工具回调到 LLMService
  _registerNotificationCallback() {
    this.llmService.onSendNotification = async (title, message, delayMinutes, type) => {
      const result = await this.notificationManager.schedule({ title, message, delayMinutes, type });
      return result;
    };

    // 通知触发时的 UI 回调
    this.notificationManager.onFire = (notif) => {
      this._showNotificationBanner(notif);
    };

    // 系统通知点击路由：按提醒类型拉起对应面板（一次性 AI 通知默认回到聊天页）
    this.notificationManager.onNotificationTap = (extra) => {
      const key = extra?.reminderKey || '';
      if (key === 'habitNoon' || key === 'habitEvening' || extra?.type === 'habit') {
        this.showHabitPanel();
      } else if (extra?.type === 'report') {
        this._openHealthPage('weekly');
      } else if (key === 'evening') {
        this._openHealthPage();
      } else if (key === 'morning') {
        this._openDailyAdvice();
      }
    };

    // record_metrics 结构化双写回调（阶段四 · 4.4）
    this.llmService.onRecordMetrics = async (args, evidence) => {
      const today = this.chatManager.getEffectiveToday();
      const result = await this.statsManager.recordMetrics(args || {}, today);
      if (result?.success && args?.fiberMeals?.length) {
        try { result.fiber = await recordDietFiber(this.fm, result.date, args.fiberMeals, evidence); }
        catch (error) {
          console.warn('[饮食] 膳食纤维保存失败', error);
          result.fiber = { saved: 0, error: '纤维明细保存失败' };
        }
      }
      // 宠物奖励（v3.23.0）：三餐（每日 3 次）/称重（每日 1 次），去重由 PetManager 内部处理
      try {
        if (result && result.success && args) {
          if (Array.isArray(args.meals) && args.meals.length > 0) await this.petManager.onMeal();
          if (typeof args.weight === 'number' && args.weight > 0) await this.petManager.onWeight();
        }
      } catch (_) { /* 宠物奖励失败不影响记录 */ }
      // 修仙奖励（v3.27.0）：服灵膳/内视并行挂接，与宠物解耦
      try {
        if (result && result.success && args) {
          if (Array.isArray(args.meals) && args.meals.length > 0) await this.cultManager.onMeal();
          if (typeof args.weight === 'number' && args.weight > 0) await this.cultManager.onWeight();
        }
      } catch (_) { /* 修仙奖励失败不影响记录 */ }
      return result;
    };
  }

  // ===== 习惯打卡 =====

  // 注册习惯打卡工具回调到 LLMService
  _registerHabitCallbacks() {
    // checkin_habit — 对话中打卡
    this.llmService.onCheckinHabit = async (habitName, amount, note) => {
      const habits = await this.habitManager.getHabits();
      // 三级匹配：精确 → 包含 → 模糊
      let habit = habits.find(h => h.name === habitName);
      if (!habit) habit = habits.find(h => h.name.includes(habitName) || habitName.includes(h.name));
      if (!habit) {
        return { success: false, message: `未找到习惯"${habitName}"，当前习惯列表：${habits.map(h => h.name).join('、') || '（无）'}` };
      }
      await this.habitManager.checkin(habit.id, amount, note);
      const progress = await this.habitManager.getTodayProgress(habit.id);
      this._refreshHabitPanelIfOpen();
      this._afterCheckin(habit.id);
      return {
        success: true,
        habit: habit.name,
        amount,
        todayTotal: progress.amount,
        goal: progress.goal,
        unit: habit.unit,
        percentage: progress.percentage,
        completed: progress.isCompleted,
        message: progress.isCompleted
          ? `${habit.name}今日已达标！累计 ${progress.amount}${habit.unit}（目标${progress.goal}${habit.unit}）`
          : `${habit.name}今日已打卡 ${progress.amount}/${progress.goal}${habit.unit}（${progress.percentage}%）`
      };
    };

    // get_habit_status — 查询打卡状态
    this.llmService.onGetHabitStatus = async (date) => {
      const habits = await this.habitManager.getHabits();
      const results = [];
      for (const habit of habits) {
        const progress = await this.habitManager.getTodayProgress(habit.id);
        const stats = await this.habitManager.getHabitStats(habit.id);
        results.push({
          name: habit.name,
          icon: habit.icon,
          todayAmount: progress.amount,
          goal: progress.goal,
          unit: habit.unit,
          percentage: progress.percentage,
          completed: progress.isCompleted,
          streak: stats.currentStreak
        });
      }
      return { date: date || this.habitManager._getToday(), habits: results };
    };

    // suggest_habit — AI 推荐习惯
    this.llmService.onSuggestHabit = async () => {
      const suggestions = await this.habitManager.suggestHabitsFromProfile(this.llm, this.chatManager.currentDate);
      return { suggestions };
    };

    // add_habit — 添加自定义习惯
    this.llmService.onAddHabit = async (name, unit, dailyGoal, icon) => {
      const habit = await this.habitManager.addHabit({
        name, unit, dailyGoal, icon: icon || '✅',
        category: 'custom', source: 'user_custom'
      });
      this._refreshHabitPanelIfOpen();
      return { success: true, habit: { id: habit.id, name: habit.name, goal: habit.dailyGoal, unit: habit.unit } };
    };

    // HabitManager 数据变化回调
    this.habitManager.onChangeCallback = () => {
      this._refreshHabitPanelIfOpen();
    };
  }

  // 打卡后统一反馈（v3.21.0 激励系统）：toast（含 streak / 里程碑庆祝）+ 刷新当日提醒文案
  // 打卡/补卡后当日重注册定点提醒 — 晚间文案随进度切换（全达标正面 ↔ 损失框架），cancel+register 幂等
  async _afterCheckin(habitId, { title = '已打卡' } = {}) {
    try {
      const stats = await this.habitManager.getHabitStats(habitId);
      const streak = stats.currentStreak;
      if (HabitManager.isMilestone(streak)) {
        this.showToast(`🏆 连续 ${streak} 天！`, '里程碑达成 — 坚持的力量', 'success');
      } else if (streak > 1) {
        this.showToast(title, `🔥 连续 ${streak} 天，继续`, 'success');
      } else {
        this.showToast(title, '第一步已经迈出来了 🎉', 'success');
      }
    } catch (_) { /* 反馈失败不影响打卡本身 */ }
    // 宠物奖励（v3.23.0）：打卡产币/掉落 + 全达标/里程碑奖励由 PetManager 内部去重，升级时 toast
    try {
      const [stats, overview] = await Promise.all([
        this.habitManager.getHabitStats(habitId),
        this.habitManager.getHabitOverview()
      ]);
      const allDone = overview.totalCount > 0 && overview.doneCount >= overview.totalCount;
      const reward = await this.petManager.onCheckin(habitId, { allDone, streak: stats.currentStreak });
      if (reward && reward.levelUp) {
        const pet = await this.petManager.getState();
        this.showToast('🎉 宠物升级', `${pet ? pet.name : '宠物'} 升到 Lv.${reward.levelUp}（${PetManager.LEVEL_NAMES[reward.levelUp - 1]}），继续加油`, 'success');
      }
    } catch (_) { /* 宠物奖励失败不影响打卡 */ }
    // 修仙奖励（v3.27.0）：吐纳 + 机缘判定（25%、日限 2 次；LLM 天道裁定，失败静默）
    try {
      const overview2 = await this.habitManager.getHabitOverview();
      const allDone2 = overview2.totalCount > 0 && overview2.doneCount >= overview2.totalCount;
      await this.cultManager.onCheckin(habitId, { allDone: allDone2 });
      this._maybeTriggerFortune().catch(() => {});
    } catch (_) { /* 修仙奖励失败不影响打卡 */ }
    this._syncDailyReminders().catch(() => {});
  }

  // 启动未完成习惯提醒检查
  _startHabitReminderCheck() {
    this._habitReminderInterval = setInterval(() => this._checkUncompletedHabits(), 2 * 60 * 60 * 1000);
    setTimeout(() => this._checkUncompletedHabits(), 5 * 60 * 1000);
  }

  async _checkUncompletedHabits() {
    // 仅前台弹具体习惯名的横幅（后台提醒已由系统级定点通知承担，避免重复打扰）
    if (typeof document !== 'undefined' && document.hidden) return;
    const now = new Date();
    const hour = now.getHours();
    if (NotificationManager.isQuietHours(hour)) return;

    const today = this.habitManager._getToday();
    let reminderLog;
    try {
      const raw = await this.fm.readFile('.meta/habit-reminders.json');
      reminderLog = raw ? JSON.parse(raw) : {};
    } catch { reminderLog = {}; }

    const slot = hour < 12 ? 'morning' : 'afternoon';
    if (reminderLog[today]?.includes(slot)) return;

    const habits = await this.habitManager.getHabits();
    const uncompleted = [];
    for (const habit of habits) {
      if (!habit.reminderEnabled) continue;
      const progress = await this.habitManager.getTodayProgress(habit.id);
      if (!progress.isCompleted) uncompleted.push(habit);
    }

    if (uncompleted.length > 0) {
      const names = uncompleted.map(h => `${h.icon} ${h.name}`).join('、');
      await this.notificationManager.schedule({
        title: '打卡提醒',
        message: `今天还有 ${uncompleted.length} 个习惯未完成：${names}`,
        delayMinutes: 0,
        type: 'custom'
      });
      reminderLog[today] = reminderLog[today] || [];
      reminderLog[today].push(slot);
      await this.fm.writeFile('.meta/habit-reminders.json', JSON.stringify(reminderLog));
    }
  }

  // 显示打卡面板
  async showHabitPanel() {
    this._habitViewDate = null; // null = 今天
    document.getElementById('habitOverlay').style.display = 'flex';
    await this._renderHabitPanel();
  }

  // 日期导航
  async _habitNavDay(delta) {
    if (this._habitViewDate === null) {
      this._habitViewDate = this.habitManager._getToday();
    }
    this._habitViewDate = this.habitManager._addDays(this._habitViewDate, delta);
    // 不允许导航到未来
    const today = this.habitManager._getToday();
    if (this._habitViewDate > today) {
      this._habitViewDate = today;
    }
    await this._renderHabitPanel();
  }

  // 渲染打卡面板
  async _renderHabitPanel() {
    const viewDate = this._habitViewDate || this.habitManager._getToday();
    const today = this.habitManager._getToday();
    const isToday = viewDate === today;

    document.getElementById('habitDateLabel').textContent = isToday ? '今天' : viewDate;

    const habits = await this.habitManager.getHabits();
    const cardsContainer = document.getElementById('habitCards');
    const emptyEl = document.getElementById('habitEmpty');
    const suggestArea = document.getElementById('habitSuggestArea');

    if (habits.length === 0) {
      cardsContainer.innerHTML = '';
      emptyEl.style.display = 'block';
      suggestArea.style.display = 'none';
      return;
    }

    emptyEl.style.display = 'none';

    // 渲染习惯卡片
    const cardsHtml = [];
    let completedCount = 0;
    let rateSum = 0;

    for (const habit of habits) {
      const checkins = await this.habitManager.getCheckinsByHabit(habit.id, viewDate, viewDate);
      const amount = checkins.reduce((sum, c) => sum + c.amount, 0);
      const percentage = habit.dailyGoal > 0 ? Math.min(100, Math.round((amount / habit.dailyGoal) * 100)) : 0;
      const isCompleted = amount >= habit.dailyGoal;
      if (isCompleted) completedCount++;

      // 近 7 天完成率（聚合均值展示在 summary 行）
      try {
        const rate = await this.habitManager.calculateCompletionRate(habit.id, 7);
        rateSum += rate.completionRate;
      } catch (_) { /* 完成率计算失败不影响卡片 */ }

      const streak = await this.habitManager.calculateStreak(habit.id);
      const streakHtml = streak > 0 ? `<span class="habit-card-streak">🔥 ${streak}天</span>` : '';

      // 快速打卡按钮（仅今天显示）
      let actionsHtml = '';
      if (isToday) {
        const quickAmounts = this._getQuickAmounts(habit);
        actionsHtml = `<div class="habit-card-actions">
          ${quickAmounts.map(a => `<button class="habit-quick-checkin" data-habit-id="${habit.id}" data-amount="${a}">+${a}${habit.unit}</button>`).join('')}
          <button class="habit-quick-checkin" data-habit-id="${habit.id}" data-custom="1">自定义</button>
        </div>`;
      }

      const completedHtml = isCompleted ? `<div class="habit-card-completed">✓ 今日已达标</div>` : '';

      cardsHtml.push(`
        <div class="habit-card ${isCompleted ? 'completed' : ''}" data-habit-id="${habit.id}">
          <div class="habit-card-header">
            <span class="habit-card-icon">${habit.icon}</span>
            <span class="habit-card-name">${habit.name}</span>
            ${streakHtml}
            <button class="habit-card-delete" data-habit-id="${habit.id}" title="删除">×</button>
          </div>
          <div class="habit-card-progress">
            <div class="habit-progress-bar">
              <div class="habit-progress-fill" style="width: ${percentage}%"></div>
            </div>
            <span class="habit-progress-text">${amount} / ${habit.dailyGoal} ${habit.unit} (${percentage}%)</span>
          </div>
          ${actionsHtml}
          ${completedHtml}
        </div>
      `);
    }

    // 昨日补卡条（仅今天视图；有漏打卡习惯才显示，v3.21.0 补卡券）
    let makeupHtml = '';
    if (isToday) {
      try {
        const unmet = await this.habitManager.getYesterdayUnmetHabits();
        if (unmet.length > 0) {
          const quota = await this.habitManager.getMakeupQuota();
          const remain = Math.max(0, quota.limit - quota.usedThisWeek);
          const rows = unmet.map(h => `
            <div class="habit-makeup-row">
              <span class="habit-makeup-name">${h.icon} ${h.name}</span>
              <button class="habit-makeup-btn" data-habit-id="${h.id}" ${quota.canUse ? '' : 'disabled'}>${quota.canUse ? '用券补卡' : '本周券已用完'}</button>
            </div>`).join('');
          makeupHtml = `
            <div class="habit-makeup-bar">
              <div class="habit-makeup-title">🎫 昨日有 ${unmet.length} 个习惯未达标 · 补卡券本周剩 ${remain} 张</div>
              ${rows}
            </div>`;
        }
      } catch (_) { /* 补卡条渲染失败不影响主面板 */ }
    }

    cardsContainer.innerHTML = makeupHtml + cardsHtml.join('');
    const summaryText = `${completedCount}/${habits.length} 已完成`;
    if (habits.length > 0) {
      document.getElementById('habitSummary').textContent = `${summaryText} · 近7天完成率 ${Math.round(rateSum / habits.length)}%`;
    } else {
      document.getElementById('habitSummary').textContent = summaryText;
    }

    // 绑定快速打卡按钮
    cardsContainer.querySelectorAll('.habit-quick-checkin').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const habitId = e.target.dataset.habitId;
        if (e.target.dataset.custom) {
          this._showCustomCheckin(habitId);
        } else {
          const amount = parseFloat(e.target.dataset.amount);
          await this.habitManager.checkin(habitId, amount);
          this._afterCheckin(habitId);
          await this._renderHabitPanel();
        }
      });
    });

    // 绑定删除按钮
    cardsContainer.querySelectorAll('.habit-card-delete').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const habitId = e.target.dataset.habitId;
        if (confirm('确定要删除这个习惯吗？历史打卡数据会保留。')) {
          await this.habitManager.deleteHabit(habitId);
          await this._renderHabitPanel();
        }
      });
    });

    // 绑定补卡按钮（用券补昨天，streak 自动接上）
    cardsContainer.querySelectorAll('.habit-makeup-btn:not([disabled])').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const habitId = e.target.dataset.habitId;
        const yesterday = this.habitManager._addDays(this.habitManager._getToday(), -1);
        const r = await this.habitManager.makeupCheckin(habitId, yesterday);
        if (r.success) {
          this._afterCheckin(habitId, { title: '已补卡，streak 接上了' });
        } else {
          this.showToast('补卡失败', r.message, 'error');
        }
        await this._renderHabitPanel();
      });
    });
  }

  // 获取快速打卡的预设数量
  _getQuickAmounts(habit) {
    if (habit.dailyGoal <= 1) return [1];
    if (habit.dailyGoal <= 5) return [1, 2];
    if (habit.dailyGoal <= 10) return [1, 5];
    if (habit.dailyGoal <= 100) return [10, 25];
    if (habit.dailyGoal <= 1000) return [100, 500];
    return [500, 1000];
  }

  // 刷新打卡面板（如果已打开）
  async _refreshHabitPanelIfOpen() {
    const overlay = document.getElementById('habitOverlay');
    if (overlay.classList.contains('show')) {
      await this._renderHabitPanel();
    }
  }

  // 显示添加习惯表单
  _showHabitAddForm() {
    document.getElementById('habitNameInput').value = '';
    document.getElementById('habitGoalInput').value = '';
    document.getElementById('habitUnitInput').value = '';
    document.getElementById('habitCategoryInput').value = 'custom';
    document.querySelectorAll('.habit-icon-option').forEach(o => o.classList.remove('active'));
    document.querySelector('.habit-icon-option[data-icon="✅"]').classList.add('active');
    document.getElementById('habitAddOverlay').style.display = 'flex';
  }

  // 确认添加习惯
  async _confirmAddHabit() {
    const name = document.getElementById('habitNameInput').value.trim();
    const goal = parseFloat(document.getElementById('habitGoalInput').value);
    const unit = document.getElementById('habitUnitInput').value.trim() || '次';
    const category = document.getElementById('habitCategoryInput').value;
    const iconEl = document.querySelector('.habit-icon-option.active');
    const icon = iconEl ? iconEl.dataset.icon : '✅';

    if (!name) { alert('请输入习惯名称'); return; }
    if (!goal || goal <= 0) { alert('请输入有效的每日目标'); return; }

    await this.habitManager.addHabit({
      name, icon, unit, dailyGoal: goal, category, source: 'user_custom'
    });

    document.getElementById('habitAddOverlay').style.display = 'none';
    await this._renderHabitPanel();
  }

  // 加载 AI 推荐习惯
  async _loadHabitSuggestions() {
    const suggestArea = document.getElementById('habitSuggestArea');
    const suggestList = document.getElementById('habitSuggestList');
    const emptyEl = document.getElementById('habitEmpty');

    suggestArea.style.display = 'block';
    emptyEl.style.display = 'none';
    suggestList.innerHTML = '<div style="color:var(--muted);padding:12px;">正在分析你的习惯档案...</div>';

    try {
      const suggestions = await this.habitManager.suggestHabitsFromProfile(this.llm, this.chatManager.currentDate);
      if (suggestions.length === 0) {
        suggestList.innerHTML = '<div style="color:var(--muted);padding:12px;">暂无推荐，请先添加自定义习惯</div>';
        return;
      }
      suggestList.innerHTML = suggestions.map((s, i) => `
        <div class="habit-suggest-item">
          <span class="habit-suggest-icon">${s.icon || '✅'}</span>
          <div class="habit-suggest-info">
            <div class="habit-suggest-name">${s.name} — 目标 ${s.dailyGoal}${s.unit}</div>
            <div class="habit-suggest-reason">${s.reason || ''}</div>
          </div>
          <button class="btn accent habit-suggest-adopt" data-idx="${i}">采纳</button>
        </div>
      `).join('');

      suggestList.querySelectorAll('.habit-suggest-adopt').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          const idx = parseInt(e.target.dataset.idx);
          await this.habitManager.adoptSuggestedHabit(suggestions[idx]);
          e.target.parentElement.style.opacity = '0.5';
          e.target.textContent = '已采纳';
          e.target.disabled = true;
          await this._renderHabitPanel();
        });
      });
    } catch (err) {
      suggestList.innerHTML = `<div style="color:var(--warn);padding:12px;">推荐失败: ${err.message}</div>`;
    }
  }

  // 显示自定义打卡弹窗
  _showCustomCheckin(habitId) {
    this._customCheckinHabitId = habitId;
    const habit = null;
    document.getElementById('habitCustomAmount').value = '';
    document.getElementById('habitCustomNote').value = '';
    document.getElementById('habitCustomCheckinOverlay').style.display = 'flex';
  }

  // 确认自定义打卡
  async _confirmCustomCheckin() {
    const amount = parseFloat(document.getElementById('habitCustomAmount').value);
    const note = document.getElementById('habitCustomNote').value.trim();
    if (!amount || amount <= 0) { alert('请输入有效的数量'); return; }
    const habitId = this._customCheckinHabitId;
    await this.habitManager.checkin(habitId, amount, note);
    document.getElementById('habitCustomCheckinOverlay').style.display = 'none';
    this._afterCheckin(habitId);
    await this._renderHabitPanel();
  }

  // ===== 运动板块（v3.22.0 — 秒表计时/GPS 测距/消耗记录）=====

  // 注册运动工具回调到 LLMService
  _registerExerciseCallbacks() {
    this.exercisePanel = new ExercisePanel(this.exerciseManager, record => this._addExerciseRecord(record),
      error => this._showExerciseFeedback('运动面板', error.message, 'error'));
    this.exerciseTracker.onPermissionDenied = () => this._refreshExercisePanelIfOpen();
    // record_exercise — 对话中记录运动（时长/距离 → MET 消耗估算 + 同名习惯联动打卡）
    this.llmService.onRecordExercise = async (args) => {
      return this._addExerciseRecord({
        name: args.name,
        durationMin: args.duration_min,
        distanceKm: args.distance_km,
        intensity: args.intensity,
        time: args.time,
        note: args.note,
        date: args.date,
        source: 'ai'
      });
    };

    // get_exercise_status — 查询运动状态（当日明细 + 近 7 天汇总）
    this.llmService.onGetExerciseStatus = async (date) => {
      const targetDate = date || this.chatManager.currentDate;
      const day = await this.exerciseManager.getDaySummary(targetDate);
      const week = await this.exerciseManager.getWeekSummary(7, targetDate);
      return {
        date: targetDate,
        today: {
          count: day.count,
          totalMin: day.timedCount ? day.totalMin : null,
          totalKm: day.totalKm,
          totalKcal: day.estimatedCount ? day.totalKcal : null,
          records: day.records.map(r => ({
            name: r.name, time: r.time, durationMin: r.durationMin, distanceKm: r.distanceKm, kcal: r.kcal,
            exercises: r.exercises?.map(({ name, sets }) => ({ name, sets }))
          }))
        },
        week: {
          count: week.count,
          activeDays: week.activeDays,
          totalMin: week.timedCount ? week.totalMin : null,
          totalKm: week.totalKm,
          totalKcal: week.estimatedCount ? week.totalKcal : null
        }
      };
    };

    // exercise_guide — 查询健身动作库（v3.31.0：876 动作；检索/详情，AI 给运动建议前先查库）
    this.llmService.onExerciseGuide = async (args) => {
      if (args && args.id) return ExerciseLibrary.toolDetailResult(args.id);
      return ExerciseLibrary.toolSearchResult(args || {});
    };

    // 数据变化 → 刷新面板
    this.exerciseManager.onChangeCallback = () => {
      this._refreshExercisePanelIfOpen();
    };
  }

  // 统一记录入口：解析最新体重 → 落盘 → 同名习惯联动打卡 → toast 反馈
  async _addExerciseRecord(input) {
    const weightKg = await this._latestWeightKg();
    const { record: r, created } = await this.exerciseManager.addRecord({ ...input, weightKg });
    let habitSync = null;
    if (created && r.date === this.exerciseManager._getToday()) {
      habitSync = await this._syncExerciseHabit(r);
      this.petManager.onExercise().catch(() => {});
      this.cultManager.onExercise().catch(() => {});
    }
    if (created) {
      const details = ExercisePanel.recordMetrics(r);
      if (r.kcal != null) details[details.length - 1] += `（MET ${r.met}·${r.metSource === 'speed' ? '按配速' : '按强度'}）`;
      const syncText = habitSync ? `\n已联动「${habitSync.name}」打卡` : '';
      this._showExerciseFeedback(`${r.icon} ${r.name} 已记录`, details.join(' · ') + syncText, 'success');
    }
    const week = input.source === 'ai' ? await this.exerciseManager.getWeekSummary(7) : null;
    return {
      success: true,
      name: r.name,
      durationMin: r.durationMin,
      distanceKm: r.distanceKm,
      kcal: r.kcal,
      met: r.met,
      metSource: r.metSource,
      weekCount: week?.count,
      weekKcal: week?.estimatedCount ? week.totalKcal : null,
      habitSync
    };
  }

  // 最新体重（趋势数据最新一条），无记录返回 null（估算走 60kg 兜底）
  async _latestWeightKg() {
    try {
      const { weights } = await this.statsManager.getDailyStats();
      return weights.length > 0 ? weights[weights.length - 1].weight : null;
    } catch (_) {
      return null;
    }
  }

  // 运动记录联动同名习惯打卡：精确 → 互相包含 → 类型关键词命中；不重复弹 streak toast（运动 toast 已提及联动）
  async _syncExerciseHabit(record) {
    try {
      const habits = await this.habitManager.getHabits();
      if (habits.length === 0) return null;
      let habit = habits.find(h => h.name === record.name);
      if (!habit) habit = habits.find(h => h.name.includes(record.name) || record.name.includes(h.name));
      if (!habit) {
        const typeKeywords = ExerciseManager.getDef(record.typeKey).keywords || [];
        habit = habits.find(h => typeKeywords.some(k => h.name.includes(k)));
      }
      if (!habit) return null;
      // 打卡量：习惯单位为分钟类按时长计，其他按 1 次
      const amount = (habit.unit || '').includes('分') ? record.durationMin : 1;
      if (!amount) return null;
      const duration = record.durationMin == null ? '' : ` ${record.durationMin}分钟`;
      await this.habitManager.checkin(habit.id, amount, `运动联动：${record.name}${duration}`);
      this._syncDailyReminders().catch(() => {}); // 打卡后刷新当日提醒文案（不弹 streak toast，避免双重提示）
      const progress = await this.habitManager.getTodayProgress(habit.id);
      return { name: habit.name, completed: progress.isCompleted };
    } catch (_) {
      return null;
    }
  }

  // 打开运动面板
  async showExercisePanel() {
    document.getElementById('exerciseOverlay').style.display = 'flex';
    await this._renderExercisePanel();
    document.getElementById('exerciseHome').scrollTop = 0;
    this._startExerciseTimerTick();
  }

  _closeExercisePanel() {
    document.getElementById('exerciseOverlay').style.display = 'none';
    this.exercisePanel.returnHome();
    this.exercisePanel.clearFeedback();
    this._stopExerciseTimerTick();
  }

  _showExerciseFeedback(title, message, type) {
    if (document.getElementById('exerciseOverlay').style.display === 'flex') {
      this.exercisePanel.showFeedback(title, message, type);
    } else {
      this.showToast(escapeHtml(title), escapeHtml(message), type);
    }
  }

  async _refreshExercisePanelIfOpen() {
    const overlay = document.getElementById('exerciseOverlay');
    if (overlay.style.display === 'flex') {
      await this._renderExercisePanel();
      this._startExerciseTimerTick();
    }
  }

  // 渲染运动面板（摘要 / 计时卡 / 快捷记录 / 历史 / 周统计）
  async _renderExercisePanel() {
    const [presets, running] = await Promise.all([
      this.exerciseManager.getPresets(),
      this.exerciseTracker.getRunning(),
      this.exercisePanel.refresh().catch(error => this._showExerciseFeedback('读取运动记录失败', error.message, 'error'))
    ]);
    this._exercisePresets = presets; // 计时开始/保存时读取

    // 计时卡（运行中 / 结束待保存 / 待机）
    this._exerciseLastWeightKg = await this._latestWeightKg();
    if (!this._exerciseStopResult || this._exerciseStopResult !== this._exerciseRenderedStop) {
      this._renderExerciseTimerCard(running);
      this._exerciseRenderedStop = this._exerciseStopResult;
    }

    const quickArea = document.getElementById('exerciseQuickArea');
    const openPresets = new Set([...quickArea.querySelectorAll('details[open]')].map(item => item.dataset.presetId));
    quickArea.innerHTML = presets.map((preset, index) => {
      const minutesButton = minutes => `<button type="button" class="btn exercise-quick-btn" data-preset-index="${index}" data-min="${minutes}">＋${minutes} 分钟</button>`;
      const extraMinutes = [...new Set(preset.quickMins)].filter(minutes => minutes !== preset.defaultMin);
      const safeId = escapeHtml(preset.id).replaceAll('"', '&quot;');
      return `
        <article class="exercise-preset-row">
          <h3 class="exercise-preset-name">${ExercisePanel.activityBadge(preset.typeKey)}${escapeHtml(preset.name)}</h3>
          <div class="exercise-preset-actions">
            ${minutesButton(preset.defaultMin)}
            <button type="button" class="btn exercise-preset-timer-btn" data-timer-preset-index="${index}">计时</button>
          </div>
          ${extraMinutes.length ? `<details class="exercise-preset-durations" data-preset-id="${safeId}"${openPresets.has(preset.id) ? ' open' : ''}>
            <summary>更多时长<svg class="ico" aria-hidden="true"><use href="#icon-chevron-down"/></svg></summary>
            <div class="exercise-preset-options">${extraMinutes.map(minutesButton).join('')}</div>
          </details>` : ''}
        </article>`;
    }).join('');

    quickArea.querySelectorAll('.exercise-quick-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const preset = presets[Number(btn.dataset.presetIndex)];
        btn.disabled = true;
        try {
          await this._addExerciseRecord({
            name: preset.name, icon: preset.icon, typeKey: preset.typeKey,
            durationMin: Number(btn.dataset.min), source: 'quick'
          });
        } catch (error) {
          this._showExerciseFeedback('运动记录保存失败', error.message, 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    quickArea.querySelectorAll('.exercise-preset-timer-btn').forEach(btn => {
      btn.addEventListener('click', () => this._startExerciseTimer(presets[Number(btn.dataset.timerPresetIndex)]));
    });
  }

  // 计时卡三态：running（运行中）/ stopping（结束待保存表单）/ idle（待机）
  _renderExerciseTimerCard(running) {
    const card = document.getElementById('exerciseTimerCard');
    const stopResult = this._exerciseStopResult;

    if (running) {
      card.className = 'exercise-timer-card running';
      const distText = running.gpsEnabled
        ? (Math.max(running.distanceM || 0, this.exerciseTracker.getLiveDistanceM()) >= 50
          ? `${(Math.max(running.distanceM || 0, this.exerciseTracker.getLiveDistanceM()) / 1000).toFixed(1)}km`
          : '定位中…')
        : '';
      card.innerHTML = `
        <div class="exercise-timer-display">
          <span class="exercise-timer-time" id="exerciseTimerTime">${ExerciseTracker.formatElapsed(running.elapsedMs)}</span>
          ${distText ? `<span class="exercise-timer-dist" id="exerciseTimerDist">${distText}</span>` : ''}
          <span class="exercise-timer-name">${escapeHtml(running.name)}${running.gpsEnabled ? ' · GPS 测距中' : ' · 仅计时'}</span>
        </div>
        <div class="exercise-timer-actions">
          <button class="btn accent" id="exerciseTimerStop">结束并记录</button>
          <button class="btn" id="exerciseTimerCancel">取消</button>
        </div>
        ${running.gpsEnabled ? '<div class="exercise-timer-hint">熄屏后 GPS 会暂停，建议亮屏运动；距离结束后可手动修改。</div>' : ''}`;
      document.getElementById('exerciseTimerStop').addEventListener('click', () => this._stopExerciseTimer());
      document.getElementById('exerciseTimerCancel').addEventListener('click', async () => {
        if (confirm('取消本次计时？不会保存记录。')) {
          await this.exerciseTracker.cancel();
          await this._renderExercisePanel();
        }
      });
      return;
    }

    if (stopResult) {
      card.className = 'exercise-timer-card awaiting-save';
      card.innerHTML = `
        <div class="exercise-save-form">
          <div class="exercise-save-row">
            <input type="number" id="exerciseSaveMin" class="settings-input" value="${stopResult.durationMin}" min="1" title="时长（分钟）">
            <input type="number" id="exerciseSaveKm" class="settings-input" value="${stopResult.distanceKm ?? ''}" step="0.1" min="0" placeholder="距离 km（可空）">
          </div>
          <div class="exercise-intensity-chips" id="exerciseIntensityChips">
            <span class="exercise-intensity-chip" data-i="low">轻松</span>
            <span class="exercise-intensity-chip active" data-i="medium">中等</span>
            <span class="exercise-intensity-chip" data-i="high">剧烈</span>
          </div>
          <div class="exercise-save-row">
            <input type="text" id="exerciseSaveNote" class="settings-input" placeholder="备注（如健身房练了腿、半场 3v3）">
          </div>
          <div class="exercise-timer-actions">
            <button class="btn accent" id="exerciseSaveConfirm">保存记录</button>
            <button class="btn" id="exerciseSaveDiscard">放弃</button>
          </div>
          <div class="exercise-timer-hint">${stopResult.gpsWasActive ? '距离来自 GPS 实测，可直接修改（熄屏期间可能不完整）。' : ''}保存后自动写入运动日志并联动同名习惯打卡。</div>
        </div>`;
      // 强度档切换 + 消耗预览实时刷新
      const updatePreview = () => {
        const min = Number(document.getElementById('exerciseSaveMin').value) || 1;
        const kmRaw = document.getElementById('exerciseSaveKm').value.trim();
        const km = kmRaw === '' ? null : Number(kmRaw);
        const chip = card.querySelector('.exercise-intensity-chip.active');
        const est = ExerciseManager.estimateKcal({
          typeKey: stopResult.typeKey, durationMin: min, distanceKm: km,
          intensity: chip?.dataset.i || 'medium', weightKg: this._exerciseLastWeightKg
        });
        document.getElementById('exerciseSaveConfirm').textContent =
          `保存记录 · 约${est.kcal}kcal（MET ${est.met}·${est.metSource === 'speed' ? '按配速' : '按强度'}）`;
      };
      card.querySelectorAll('.exercise-intensity-chip').forEach(ch => {
        ch.addEventListener('click', () => {
          card.querySelectorAll('.exercise-intensity-chip').forEach(c => c.classList.remove('active'));
          ch.classList.add('active');
          updatePreview();
        });
      });
      document.getElementById('exerciseSaveMin').addEventListener('input', updatePreview);
      document.getElementById('exerciseSaveKm').addEventListener('input', updatePreview);
      document.getElementById('exerciseSaveConfirm').addEventListener('click', () => this._confirmSaveTimerRecord());
      document.getElementById('exerciseSaveDiscard').addEventListener('click', () => {
        this._exerciseStopResult = null;
        this._renderExercisePanel();
      });
      updatePreview();
      return;
    }

    card.className = 'exercise-timer-card';
    card.innerHTML = `
      <div class="exercise-timer-idle">
        <div class="exercise-timer-intro">
          <span class="icon-badge tone-blue"><svg class="ico" aria-hidden="true"><use href="#icon-stopwatch"/></svg></span>
          <div><strong>秒表计时</strong><p>常用户外运动可用 GPS 测距</p></div>
        </div>
        <button class="btn" id="exerciseTimerStartFree" type="button">自由计时</button>
      </div>`;
    document.getElementById('exerciseTimerStartFree').addEventListener('click', () => this._startExerciseTimer(null));
  }

  // 开始计时（preset 为 null 时自由计时）
  async _startExerciseTimer(preset) {
    const typeKey = preset ? preset.typeKey : 'other';
    const outdoor = ExerciseManager.getDef(typeKey).outdoor;
    const r = await this.exerciseTracker.start({
      name: preset ? preset.name : '自由运动',
      icon: preset ? preset.icon : '💪',
      typeKey,
      presetId: preset ? preset.id : null,
      gps: outdoor
    });
    this._exerciseStopResult = null;
    if (outdoor && !r.gpsActive) {
      this._showExerciseFeedback('已开始计时（仅计时）', r.gpsReason === 'permission_denied'
        ? '定位权限未授权，距离可结束后手动填写'
        : '定位不可用，距离可结束后手动填写', 'info');
    }
    await this._renderExercisePanel();
    document.getElementById('exerciseHome').scrollTop = 0;
    this._startExerciseTimerTick();
  }

  async _stopExerciseTimer() {
    const r = await this.exerciseTracker.stop();
    if (!r) return;
    this._exerciseStopResult = r;
    this._stopExerciseTimerTick();
    await this._renderExercisePanel();
  }

  // 保存计时产生的运动记录
  async _confirmSaveTimerRecord() {
    const r = this._exerciseStopResult;
    const save = document.getElementById('exerciseSaveConfirm');
    const discard = document.getElementById('exerciseSaveDiscard');
    if (!r || !save || save.disabled) return;
    const min = Number(document.getElementById('exerciseSaveMin').value) || r.durationMin;
    const kmRaw = document.getElementById('exerciseSaveKm').value.trim();
    const km = kmRaw === '' ? null : Number(kmRaw);
    const chip = document.querySelector('#exerciseTimerCard .exercise-intensity-chip.active');
    const note = document.getElementById('exerciseSaveNote').value.trim();
    save.disabled = true;
    discard.disabled = true;
    try {
      await this._addExerciseRecord({
        name: r.name, icon: r.icon, typeKey: r.typeKey,
        durationMin: min, distanceKm: km, intensity: chip?.dataset.i || 'medium',
        note, source: 'timer'
      });
      this._exerciseStopResult = null;
      await this._renderExercisePanel();
    } catch (error) {
      this._showExerciseFeedback('运动记录保存失败', error.message, 'error');
    } finally {
      save.disabled = false;
      discard.disabled = false;
    }
  }

  // 秒表显示 1s tick（仅面板打开且有活动计时；时间由 tracker 按时间戳实时计算，此处只刷 DOM）
  _startExerciseTimerTick() {
    this._stopExerciseTimerTick();
    this._exerciseTickInterval = setInterval(async () => {
      const overlay = document.getElementById('exerciseOverlay');
      if (!overlay || overlay.style.display !== 'flex') return;
      const timeEl = document.getElementById('exerciseTimerTime');
      if (!timeEl) {
        this._stopExerciseTimerTick();
        return;
      }
      const running = await this.exerciseTracker.getRunning();
      if (!running) {
        this._stopExerciseTimerTick();
        return;
      }
      timeEl.textContent = ExerciseTracker.formatElapsed(running.elapsedMs);
      const distEl = document.getElementById('exerciseTimerDist');
      if (distEl && running.gpsEnabled) {
        const meters = Math.max(running.distanceM || 0, this.exerciseTracker.getLiveDistanceM());
        if (meters >= 50) distEl.textContent = `${(meters / 1000).toFixed(1)}km`;
      }
    }, 1000);
  }

  _stopExerciseTimerTick() {
    if (this._exerciseTickInterval) {
      clearInterval(this._exerciseTickInterval);
      this._exerciseTickInterval = null;
    }
  }

  // 常用运动管理弹窗
  async _showExercisePresetManage() {
    document.getElementById('exercisePresetName').value = '';
    document.getElementById('exercisePresetMin').value = '30';
    document.getElementById('exercisePresetType').value = 'other';
    document.querySelectorAll('.exercise-icon-option').forEach(o => o.classList.remove('active'));
    const defaultIcon = document.querySelector('.exercise-icon-option[data-icon="💪"]');
    if (defaultIcon) defaultIcon.classList.add('active');
    await this._renderExercisePresetList();
    document.getElementById('exercisePresetOverlay').style.display = 'flex';
  }

  async _renderExercisePresetList() {
    const listEl = document.getElementById('exercisePresetList');
    const presets = await this.exerciseManager.getPresets();
    if (presets.length === 0) {
      listEl.innerHTML = '<div style="font-size:12px;color:var(--muted2);">（还没有常用运动）</div>';
      return;
    }
    listEl.innerHTML = presets.map(p => `
      <div class="exercise-preset-manage-row">
        <span>${p.icon} ${escapeHtml(p.name)}<span style="color:var(--muted2);font-size:11.5px;"> · 默认 ${p.defaultMin} 分钟</span></span>
        <button class="exercise-record-delete" data-preset-del-id="${p.id}" title="删除常用">×</button>
      </div>`).join('');
    listEl.querySelectorAll('[data-preset-del-id]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        if (confirm('删除这个常用运动？（已有运动记录保留）')) {
          await this.exerciseManager.deletePreset(e.target.dataset.presetDelId);
          await this._renderExercisePresetList();
          await this._renderExercisePanel();
        }
      });
    });
  }

  async _confirmAddExercisePreset() {
    const name = document.getElementById('exercisePresetName').value.trim();
    if (!name) { alert('请输入运动名称'); return; }
    const typeKey = document.getElementById('exercisePresetType').value;
    const defaultMin = Number(document.getElementById('exercisePresetMin').value) || 30;
    const iconEl = document.querySelector('.exercise-icon-option.active');
    const icon = iconEl ? iconEl.dataset.icon : '💪';
    const quickMins = [...new Set([15, 30, defaultMin, Math.round(defaultMin * 1.5)])].sort((a, b) => a - b);
    await this.exerciseManager.addPreset({ name, icon, typeKey, defaultMin, quickMins });
    document.getElementById('exercisePresetOverlay').style.display = 'none';
    await this._renderExercisePanel();
  }

  // ===== 宠物（v3.23.0 对标 QQ 宠物：状态四维/喂养互动/轻币商店/成长等级）=====

  // 注册宠物工具回调到 LLMService（pet_status / pet_care）+ 数据变化联动 UI
  _registerPetCallbacks() {
    this.llmService.onGetPetName = async () => (await this.petManager.getState())?.name;
    // pet_status — AI 查询宠物状态（摘要行同时用于 buildSystemPrompt 动态注入）
    this.llmService.onGetPetStatus = async () => {
      const state = await this.petManager.getState();
      if (!state) return null;
      return {
        name: state.name,
        species: state.species,
        level: state.level,
        exp: state.exp,
        coins: state.coins,
        stats: state.stats,
        sick: state.sick,
        ranAway: state.ranAway,
        inventory: state.inventory,
        rewardsToday: state.rewardsToday || null, // 今日已获奖励（v3.25.0，AI 可自然播报）
        diary: state.diary || null,               // 今日心声（v3.25.0）
        specials: await this.petManager.getSpecials(), // 今日特供（v3.26.0，AI 可推荐）
        summary: await this.petManager.summaryLine()
      };
    };

    // pet_care — AI 代操作：action = status | feed | clean | play | heal（feed/heal 需带 item 物品 key）
    this.llmService.onPetCare = async (action, item) => {
      if (action === 'status') {
        const state = await this.petManager.getState();
        return state
          ? { success: true, summary: await this.petManager.summaryLine(), stats: state.stats, sick: state.sick, ranAway: state.ranAway }
          : { success: false, message: '用户还没有宠物' };
      }
      if (action === 'feed' || action === 'clean' || action === 'heal') {
        if (!item) {
          return { success: false, message: '请指定物品 key（商店内：食物 apple/carrot/riceball/cake/bento，清洁 soap/bath，药品 medicine）' };
        }
        return this.petManager.useItem(item);
      }
      if (action === 'play') {
        return item ? this.petManager.useItem(item) : this.petManager.freePlay(); // 无玩具 → 免费摸摸头
      }
      return { success: false, message: `未知操作: ${action}（可选 status/feed/clean/play/heal）` };
    };

    // pet_craft — AI 现场制作道具（v3.26.0）：AI 参数即作品，系统收敛数值后入包
    this.llmService.onPetCraft = async (args) => this.petManager.craftItem(args || {});

    // pet_travel — AI 旅行操作：action = status | pack | unpack（pack/unpack 需带 item 食物 key）
    this.llmService.onPetTravel = async (action, item) => {
      if (action === 'status') {
        const travel = await this.petManager.getTravelStatus();
        if (!travel) return { success: false, message: '用户还没有宠物' };
        return { success: true, travel };
      }
      if (action === 'pack') {
        if (!item) return { success: false, message: '请指定要装进行李的食物 key（apple 苹果/carrot 胡萝卜/riceball 饭团/cake 蛋糕/bento 大餐）' };
        return this.petManager.packBag(item);
      }
      if (action === 'unpack') {
        if (!item) return { success: false, message: '请指定要从行李取出的物品 key' };
        return this.petManager.unpackBag(item);
      }
      return { success: false, message: `未知操作: ${action}（可选 status/pack/unpack）` };
    };

    // 数据变化 → 刷新打开的面板
    this.petManager.onChangeCallback = () => {
      this._refreshPetPanelIfOpen();
    };
  }

  // 跨天结算后宠物事件分发：生病/出走/出发/明信片/回家 → 通知（一次性，不扩 DAILY_IDS）
  async _handlePetTickEvents(yesterdayDate, petResult, { useModel = true } = {}) {
    try {
      const state = await this.petManager.getState();
      if (!state) return;
      if (petResult.ranAway) {
        await this.notificationManager.schedule({
          title: `${state.name} 出走了`,
          message: '病了太久没人照顾，它留下字条离开了。打开宠物面板接它回家吧。',
          delayMinutes: 0,
          type: 'custom'
        });
      } else if (petResult.becameSick) {
        await this.notificationManager.schedule({
          title: `${state.name} 生病了`,
          message: '一直饿肚子/脏兮兮的，它生病了。喂点吃的、洗个澡，或喂感冒药吧。',
          delayMinutes: 0,
          type: 'custom'
        });
      }
      // 旅行出发（v3.24.0）
      if (petResult.departed) {
        const dest = PetManager.getDestination(petResult.destination);
        await this.notificationManager.schedule({
          title: `${state.name} 出发去旅行了`,
          message: `背上行囊去了${dest.name} ${dest.icon}，行李里有你准备的便当。等它寄明信片回来吧。`,
          delayMinutes: 0,
          type: 'custom'
        });
      }
      // 明信片：LLM 生成（失败重试 1 次 → 降级模板），照 AI 周报的失败模式
      // 注意：两次生成失败都不能抛出 —— 必须落到模板兜底，否则明信片永远不落盘
      if (petResult.postcardIntent) {
        const intent = petResult.postcardIntent;
        try {
          let text = null;
          if (useModel) try {
            text = await this._stepTimeout(this._generatePetPostcard(yesterdayDate, intent), 120000, '宠物明信片');
          } catch (e1) {
            console.warn('[PetPostcard] 首次生成失败，10s 后重试:', e1.message);
            await new Promise((r) => setTimeout(r, 10000));
            try {
              text = await this._stepTimeout(this._generatePetPostcard(yesterdayDate, intent), 120000, '宠物明信片');
            } catch (e2) {
              console.warn('[PetPostcard] 重试仍失败，使用模板文案:', e2.message);
            }
          }
          const dest = PetManager.getDestination(intent.destination);
          const card = await this.petManager.addPostcard({
            destination: dest.key,
            icon: dest.icon,
            text: (text && text.length > 10) ? text : PetManager.buildPostcardTemplate(intent.destination, intent.tripDay, intent.allDone),
            date: yesterdayDate
          });
          await this.notificationManager.schedule({
            title: `📮 ${state.name} 寄来一张明信片`,
            message: `来自${dest.name}：${card.text.slice(0, 40)}…`,
            delayMinutes: 0,
            type: 'custom'
          });
        } catch (e) {
          console.warn('[PetPostcard] 明信片落盘失败（不阻塞结算）:', e.message);
        }
      }
      // 回家 + 特产（v3.26.0）：LLM 按目的地现编一件动态特产，失败降级静态随机
      if (petResult.returned && petResult.travelSummary) {
        const t = petResult.travelSummary;
        let souvenirText = '';
        if (useModel && petResult.souvenirIntent) {
          try {
            let item;
            try {
              item = await this._stepTimeout(this._generateSouvenir(petResult.souvenirIntent.destination), 120000, '宠物特产');
            } catch (e1) {
              await new Promise((r) => setTimeout(r, 10000));
              item = await this._stepTimeout(this._generateSouvenir(petResult.souvenirIntent.destination), 120000, '宠物特产');
            }
            if (item) {
              const full = await this.petManager.addCustomItem({ ...item, source: 'travel', buyable: false, date: yesterdayDate });
              if (full) {
                await this.petManager.grantItem(full.key, 1);
                souvenirText = `${full.icon} ${full.name}`;
              }
            }
          } catch (e) {
            console.warn('[PetSouvenir] 特产现编失败，降级静态随机:', e.message);
          }
        }
        if (!souvenirText) {
          const n = Math.random() < 0.5 ? 1 : 2;
          const names = [];
          for (let i = 0; i < n; i++) {
            const key = PetManager.TRAVEL_SOUVENIRS[Math.floor(Math.random() * PetManager.TRAVEL_SOUVENIRS.length)];
            await this.petManager.grantItem(key, 1);
            const it = PetManager.getItem(key);
            names.push(`${it.icon} ${it.name}`);
          }
          souvenirText = names.join('、');
        }
        await this.notificationManager.schedule({
          title: `🏠 ${state.name} 回家啦`,
          message: `从${t.destinationName}回来了，带回 ${souvenirText}${t.bonusExp > 0 ? `。你旅行期间坚持打卡，它玩得特别尽兴（+${t.bonusExp} 成长、+${t.bonusCoins} 币）` : ''}`,
          delayMinutes: 0,
          type: 'custom'
        });
      }
    } catch (_) { /* 通知失败不影响结算 */ }
  }

  // LLM 生成宠物"今日心声" + 合并更新性格档案（v3.25.0；一次调用双产出）
  // 返回 true 表示有有效落盘（diary 或 personalityMd 至少其一）；失败/无效返回 false（静默跳过，宁缺毋滥）
  async _generatePetVoice(yesterdayDate) {
    if (!this.llm || !(this._settlementRun ? this._settlementLlm : this.llm).chat) return false;
    const state = await this.petManager.getState();
    if (!state) return false;
    const personalityMd = (await this.fm.readFile('rules/pet-personality.md')) || '（暂无性格档案）';
    const dayLog = (await this.fm.readFile(`pet/${yesterdayDate}.md`)) || '（昨日无宠物动态）';
    // 昨日用户行为达标情况（心声里可自然回应主人表现）
    let behaviorText = '昨日无打卡数据';
    try {
      const habits = await this.habitManager.getHabits();
      if (habits.length > 0) {
        const checkins = JSON.parse((await this.fm.readFile('.meta/habit-checkins.json')) || '[]');
        const done = new Set(checkins.filter(c => c.date === yesterdayDate).map(c => c.habitId));
        behaviorText = `昨日习惯完成 ${habits.filter(h => done.has(h.id)).length}/${habits.length}`;
      }
    } catch (_) { /* 行为数据缺失不阻塞 */ }

    const sys = `你是虚拟宠物「${state.name}」（${PetManager.speciesDef(state.species).label}，Lv.${state.level}）的内心声音生成器。基于性格档案、昨日发生的具体事件和主人的表现，输出 JSON（不要 code fence、不要解释）：
{"diary": "第一人称今日心声，60-100 字，语气贴合性格档案，提到昨天的具体事件，温暖可爱，不说教不催促",
 "personalityMd": "合并旧档案与昨日新观察后的完整性格档案 Markdown：保持原分段结构，新观察带日期标注，近期观察最多保留 10 条；没有值得新增的观察时原样返回旧档案全文"}`;
    const user = `## 当前性格档案
${personalityMd}

## 昨日宠物动态（${yesterdayDate}）
${dayLog}

## 主人表现
${behaviorText}

请输出 JSON：`;
    const resp = await (this._settlementRun ? this._settlementLlm : this.llm).chat(
      [
        { role: 'system', content: sys },
        { role: 'user', content: user }
      ],
      null,
      { task: 'pet_voice' }
    );
    const parsed = PetManager.parseVoiceReply(resp && resp.content);
    if (!parsed) return false;
    let saved = false;
    if (parsed.personalityMd) {
      await this.fm.writeFile('rules/pet-personality.md', parsed.personalityMd);
      saved = true;
    }
    if (parsed.diary) {
      await this.petManager.saveDiary(yesterdayDate, parsed.diary);
      saved = true;
    }
    return saved;
  }

  // LLM 生成"每日特供"道具（v3.26.0）：结合近期对话上下文/季节/性格生成 1-2 个当日限定
  // 返回 true 表示有有效上架；失败/无效返回 false（静默跳过）
  async _generatePetSpecials(yesterdayDate) {
    if (!this.llm || !(this._settlementRun ? this._settlementLlm : this.llm).chat) return false;
    const state = await this.petManager.getState();
    if (!state) return false;
    // 近 2 天对话摘要（各截 500 字）——道具与用户生活强关联的素材来源
    const chatParts = [];
    for (const d of [yesterdayDate, StatsManager._shiftDate(yesterdayDate, -1)]) {
      const md = await this.fm.readFile(`chat/${d}.md`);
      if (md) chatParts.push(`【${d}】${md.slice(0, 500)}`);
    }
    const chatText = chatParts.join('\n\n') || '（近两天无对话）';
    const personality = ((await this.fm.readFile('rules/pet-personality.md')) || '').slice(0, 300);
    const existing = (await this.petManager.getCustomItems()).map(i => i.name).slice(0, 10).join('、') || '（无）';
    const month = new Date().getMonth() + 1;
    const season = month >= 3 && month <= 5 ? '春' : month >= 6 && month <= 8 ? '夏' : month >= 9 && month <= 11 ? '秋' : '冬';

    const sys = `你在为虚拟宠物商店设计"今日特供"道具。根据主人的近期生活（对话内容）、季节和宠物性格，设计 1-2 个当日限定道具，输出 JSON（不要 code fence）：
{"specials": [ { "name": "4-8字可爱具体（可结合主人聊过的事物命名，如聊了加班→"加班回血咖啡"）", "icon": "一个贴切emoji", "kind": "food 或 toy 或 care", "hunger": "food 时 10-50", "mood": "toy 10-25 / food 0-10 / care 0-5", "clean": "care 时 10-60", "price": "6-15", "desc": "一句描述（20字内），点出与主人生活的关联" } ] }
要求：与主人近两天聊到的具体事物强相关；效果数值合理不要爆炸；kind 优先 food/toy；避免与已有道具重名。`;
    const user = `## 主人近两天的生活
${chatText}

## 宠物性格（参考）
${personality}

## 季节：${season}（${month} 月）
## 已有道具（不要重名）：${existing}

请输出 JSON：`;
    const resp = await (this._settlementRun ? this._settlementLlm : this.llm).chat(
      [
        { role: 'system', content: sys },
        { role: 'user', content: user }
      ],
      null,
      { task: 'pet_specials' }
    );
    const items = PetManager.parseItemsReply(resp && resp.content);
    if (items.length === 0) return false;
    let saved = false;
    for (const item of items) {
      const full = await this.petManager.addCustomItem({ ...item, source: 'daily', buyable: true, date: yesterdayDate });
      if (full) {
        saved = true;
        console.log(`[PetSpecials] 今日特供上架：${full.icon} ${full.name}`);
      }
    }
    return saved;
  }

  // LLM 现编旅行特产（v3.26.0）：按目的地生成一件动态物品；失败返回 null（app.js 降级静态随机）
  async _generateSouvenir(destKey) {
    if (!this.llm || !(this._settlementRun ? this._settlementLlm : this.llm).chat) return null;
    const dest = PetManager.getDestination(destKey);
    const personality = ((await this.fm.readFile('rules/pet-personality.md')) || '').slice(0, 300);
    const sys = `为虚拟宠物旅行回家设计一件特产（只输出 JSON，不要 code fence）：
{"name": "4-8字，与目的地强相关", "icon": "一个贴切emoji", "kind": "food 或 toy", "hunger": "food 时 10-40", "mood": "toy 10-20 / food 0-8", "price": "6-15", "desc": "一句来历或口感描述（20字内）"}
要求：当地食物或风物，名字可爱具体；kind 二选一。`;
    const user = `目的地：${dest.name}（${dest.hint}）。宠物性格参考：${personality}。请输出 JSON：`;
    const resp = await (this._settlementRun ? this._settlementLlm : this.llm).chat(
      [
        { role: 'system', content: sys },
        { role: 'user', content: user }
      ],
      null,
      { task: 'pet_souvenir' }
    );
    const obj = PetManager.extractJson(resp && resp.content);
    if (!obj) return null;
    return PetManager.sanitizeCustomItem({ ...obj, kind: obj.kind === 'toy' ? 'toy' : 'food' });
  }

  // LLM 生成宠物明信片文案（旅行青蛙式）；返回 null 走模板降级
  async _generatePetPostcard(yesterdayDate, intent) {
    if (!this.llm || !(this._settlementRun ? this._settlementLlm : this.llm).chat) return null;
    const state = await this.petManager.getState();
    if (!state) return null;
    const dest = PetManager.getDestination(intent.destination);
    const sys = `你是用户养的虚拟宠物「${state.name}」（${PetManager.speciesDef(state.species).label}），正在独自旅行，写一张寄给主人的明信片。
规则：
1. 第一人称，60-90 字，只输出明信片正文（不要标题、不要引号、不要 markdown）
2. 融入目的地的场景细节：${dest.hint}
3. 温暖可爱，结尾问候主人或提一句旅行收获；不催促、不说教
${intent.allDone ? '4. 主人旅行期间坚持完成了所有习惯，要为此真诚地夸夸主人' : '4. 语气轻松，不要因为主人漏打卡而失望或指责'}`;
    const user = `旅行第 ${intent.tripDay} 天（共 ${intent.tripDays} 天），目的地：${dest.name}。请写明信片正文：`;
    const resp = await (this._settlementRun ? this._settlementLlm : this.llm).chat(
      [
        { role: 'system', content: sys },
        { role: 'user', content: user }
      ],
      null,
      { task: 'pet_postcard' }
    );
    const text = ((resp && resp.content) || '').trim();
    return text.length > 10 ? text : null; // 太短视为失败走模板
  }

  // 打开宠物面板
  async showPetPanel() {
    document.getElementById('petOverlay').style.display = 'flex';
    await this._renderPetPanel();
  }

  async _refreshPetPanelIfOpen() {
    const overlay = document.getElementById('petOverlay');
    if (overlay && overlay.style.display === 'flex') await this._renderPetPanel();
  }

  // 状态条行（val < 30 红 / < 60 黄）
  _petStatRow(label, val) {
    const cls = val < 30 ? 'bad' : val < 60 ? 'warn' : '';
    return `<div class="pet-stat"><span class="pet-stat-label">${label}</span><div class="pet-stat-bar"><div class="pet-stat-fill ${cls}" style="width:${val}%"></div></div><span class="pet-stat-val">${val}</span></div>`;
  }

  // 物品网格项（bag: { apple: 2, ... }，data-use/use 或 data-buy/buy 供事件委托）
  _petItemGrid(items, bag, mode) {
    return items.map(i => {
      const count = bag[i.key] || 0;
      const effect = i.heal ? '治病'
        : [i.hunger, i.clean, i.mood].filter(Boolean).map(v => `+${v}`).join('/');
      const label = mode === 'shop'
        ? `<div class="pet-item-price">🪙 ${i.price}</div>`
        : `<div class="pet-item-count">×${count}</div>`;
      return `<button class="${mode === 'shop' ? 'pet-shop-item' : 'pet-inv-item'}" data-${mode}="${i.key}" type="button" title="${escapeHtml(i.name)}（${effect}）${i.desc ? ' ' + escapeHtml(i.desc) : ''}">
        <div class="pet-item-icon">${i.icon}</div>
        <div class="pet-item-name">${escapeHtml(i.name)}</div>
        <div class="pet-item-effect">${effect}</div>
        ${label}
      </button>`;
    }).join('');
  }

  async _renderPetPanel() {
    const summaryEl = document.getElementById('petSummary');
    const contentEl = document.getElementById('petContent');
    let state;
    try {
      state = await this.petManager.getState();
    } catch (e) {
      summaryEl.textContent = '宠物数据读取失败';
      contentEl.innerHTML = `<div class="pet-setup"><div class="pet-setup-note">读取失败：${escapeHtml(e.message)}<br>请重启应用重试。</div></div>`;
      return;
    }

    // ===== 首次引导：物种选择 + 命名 =====
    if (!state) {
      summaryEl.textContent = '还没有宠物';
      const active = this._petSetupSpecies || PetManager.SPECIES[0].key;
      // 切换物种会整块重绘，保留用户已输入的名字
      const prevInput = document.getElementById('petNameInput');
      const prevName = prevInput ? prevInput.value : '';
      contentEl.innerHTML = `
        <div class="pet-setup">
          <div class="pet-setup-title">领养一只小伙伴</div>
          <div class="pet-setup-note">它靠你的真实减肥行为过日子：打卡、记饮食、运动、称重都会让它更开心，还会掉落宠粮和轻币。<br>长时间不照顾它，它会饿肚子、生病，甚至离家出走哦。</div>
          <div class="pet-species-picker">
            ${PetManager.SPECIES.map(s => `<button class="pet-species-option ${s.key === active ? 'active' : ''}" data-pet-species="${s.key}" type="button"><span class="pet-species-emoji">${s.icon}</span><span class="pet-species-label">${s.label}</span></button>`).join('')}
          </div>
          <div class="settings-row pet-setup-input">
            <input type="text" class="settings-input" id="petNameInput" placeholder="给它取个名字（最多 8 字）" maxlength="8" value="${escapeHtml(prevName)}">
          </div>
          <button class="btn accent" id="petSetupConfirm" type="button">领养它</button>
        </div>`;
      return;
    }

    // ===== 主面板 =====
    const def = PetManager.speciesDef(state.species);
    const lv = PetManager.levelOf(state.exp);
    const s = state.stats;
    summaryEl.textContent = `${def.icon} ${state.name} · Lv.${lv.level} ${lv.name} · 🪙 ${state.coins} 轻币`;

    // 旅行状态（v3.24.0）
    const todayStr = this.chatManager.getEffectiveToday();
    const travel = state.travel || { status: 'home', bag: {}, tripLog: [] };
    const travelUnlocked = PetManager.isTravelUnlockedState(state);
    const travelDest = PetManager.getDestination(travel.destination);
    const travelBagCount = Object.values(travel.bag || {}).reduce((a, b) => a + (b || 0), 0);
    const travelDay = (travel.status === 'traveling' && travel.departDate)
      ? PetManager.daysBetween(travel.departDate, this.chatManager.getEffectiveToday())
      : null;
    const postcards = await this.petManager.getPostcards();

    // 形象与气泡（状态驱动）
    const emojiCls = state.sick ? 'sick' : s.clean < 30 ? 'dirty' : s.mood < 40 ? 'mood-low' : '';
    const emoji = state.ranAway ? '📮' : def.icon;
    const bubble = state.ranAway ? '留下一张字条……'
      : travel.status === 'traveling' ? `去${travelDest.name}旅行啦，玩得很开心`
      : state.sick ? '🤒 没精神，好像生病了'
      : s.hunger < 30 ? '肚子咕咕叫…'
      : s.clean < 30 ? '身上黏黏的…'
      : s.mood < 40 ? '好无聊啊……'
      : (s.hunger >= 80 && s.mood >= 80) ? '今天也元气满满！'
      : '主人要常来找我玩呀';

    // 等级进度
    const levelBar = lv.nextExp === null
      ? `<div class="pet-level-row"><span class="pet-level-name">Lv.${lv.level} ${lv.name}</span><div class="pet-level-bar"><div class="pet-level-fill" style="width:100%"></div></div><span class="pet-level-next">满级</span></div>`
      : `<div class="pet-level-row"><span class="pet-level-name">Lv.${lv.level} ${lv.name}</span><div class="pet-level-bar"><div class="pet-level-fill" style="width:${Math.round(lv.progress * 100)}%"></div></div><span class="pet-level-next">成长 ${state.exp}/${lv.nextExp}</span></div>`;

    // 生病提示
    const sickBanner = state.ranAway
      ? `<div class="pet-away-card">
          <div class="pet-away-emoji">📮</div>
          <div class="pet-setup-title">${escapeHtml(state.name)} 出走了</div>
          <div class="pet-away-note">"对不起…病了这么久都没人来照顾我，我先去朋友家住几天。<br>等你想起我的时候，随时来接我回家。"</div>
          <button class="btn accent" id="petComeBackBtn" type="button">接它回家</button>
        </div>`
      : state.sick
        ? `<div class="pet-sick-banner">🤒 <b>${escapeHtml(state.name)} 生病了</b> — 喂点吃的、洗个澡，或喂💊感冒药（商店有售）。病太久了它会离家出走！</div>`
        : '';

    // 背包（按用途分组展示，含动态物品池 v3.26.0）
    const inv = state.inventory || {};
    const invCount = Object.values(inv).reduce((a, b) => a + (b || 0), 0);
    const customItems = await this.petManager.getCustomItems();
    const allItems = PetManager.SHOP.concat(customItems);
    const itemsByKey = new Map(allItems.map(item => [item.key, item]));
    const foodItems = allItems.filter(i => i.kind === 'food' && !i.onlyTravel);
    const careItems = allItems.filter(i => i.kind === 'care');
    const toyItems = allItems.filter(i => i.kind === 'toy');
    const unknownItems = Object.entries(inv).filter(([key, count]) => count > 0 && !itemsByKey.has(key));
    const unknownHtml = unknownItems.map(([, count]) => `<div class="pet-inv-item"><div class="pet-item-icon">📦</div><div class="pet-item-name">资料缺失的旧物品</div><div class="pet-item-count">×${escapeHtml(count)}</div></div>`).join('');
    const invHtml = invCount === 0
      ? `<div class="pet-inv-empty">背包空空如也 — 打卡/记饮食/运动会掉落物品，也可以在下面商店用轻币买</div>`
      : `<div class="pet-inv-grid">${this._petItemGrid(foodItems.concat(toyItems, careItems), inv, 'inv')}${unknownHtml}</div>`;

    // 成长日志（近 8 条，最新在前）+ 今日心声卡（v3.25.0，昨日/今日的才显示）
    const logs = (state.log || []).slice(-8).reverse();
    const logHtml = logs.length === 0
      ? `<div class="pet-log"><div class="pet-log-item">暂无动态</div></div>`
      : `<div class="pet-log">${logs.map(l => `<div class="pet-log-item">${l.time} ${escapeHtml(l.text)}</div>`).join('')}</div>${state.log.length > 8 ? '<div class="pet-log-more">仅显示最近 8 条</div>' : ''}`;
    const diary = state.diary || {};
    const yesterdayStr = StatsManager._shiftDate(todayStr, -1);
    const diaryHtml = (diary.text && (diary.date === todayStr || diary.date === yesterdayStr))
      ? `<div class="pet-postcard pet-diary"><div class="pet-postcard-head">💭 ${escapeHtml(diary.date)} 的心声</div><div class="pet-postcard-text">${escapeHtml(diary.text)}</div></div>`
      : '';

    // 旅行区（v3.24.0 旅行青蛙式：Lv.5 解锁 → 打包食物 → 跨天出发 → 旅行中寄明信片 → 归期带特产回家）
    let travelHtml = '';
    if (!travelUnlocked) {
      const need = PetManager.TRAVEL_UNLOCK_LEVEL - lv.level;
      travelHtml = `<div class="pet-travel-banner">🔒 升到 Lv.${PetManager.TRAVEL_UNLOCK_LEVEL}（${PetManager.LEVEL_NAMES[PetManager.TRAVEL_UNLOCK_LEVEL - 1]}）解锁旅行，还差 ${need} 级 — 多打卡/多运动就快了</div>`;
    } else if (travel.status === 'traveling') {
      travelHtml = `<div class="pet-travel-banner">🎒 正在「${travelDest.icon} ${travelDest.name}」旅行（第 ${travelDay} 天/共 ${travel.days} 天）—— 旅行中不用喂食，等它寄明信片回家吧</div>`;
    } else {
      let packHtml = '';
      if (this._petPackOpen) {
        const foodInv = allItems.filter(i => i.kind === 'food' && !i.onlyTravel && (inv[i.key] || 0) > 0);
        const bagGrid = travelBagCount > 0
          ? `<div class="pet-inv-grid">${Object.entries(travel.bag || {}).map(([k, n]) => {
              const item = itemsByKey.get(k);
              const key = escapeHtml(k).replaceAll('"', '&quot;');
              return `<button class="pet-inv-item" data-unpack="${key}" type="button" title="取出行李"><div class="pet-item-icon">${escapeHtml(item?.icon || '📦')}</div><div class="pet-item-name">${escapeHtml(item?.name || '资料缺失的旧物品')}</div><div class="pet-item-count">×${escapeHtml(n)}</div></button>`;
            }).join('')}</div>
            <div class="pet-travel-banner">🧳 行李就绪（${travelBagCount} 件）— 下次跨天结算时出发；食物越多旅行越久（1 件约 1-2 天，2 件以上 2-3 天），旅行期间坚持打卡它玩得更尽兴</div>`
          : '<div class="pet-inv-empty">从背包装入食物开始收拾行李</div>';
        packHtml = `
          <div class="pet-section-title">🥘 可装入行李的食物</div>
          ${foodInv.length === 0 ? '<div class="pet-inv-empty">背包里没有食物 — 打卡掉落或商店购买后再装</div>' : `<div class="pet-inv-grid">${foodInv.map(i => `<button class="pet-inv-item" data-pack="${i.key}" type="button" title="装进行李"><div class="pet-item-icon">${i.icon}</div><div class="pet-item-name">${escapeHtml(i.name)}</div><div class="pet-item-count">×${inv[i.key]}</div></button>`).join('')}</div>`}
          <div class="pet-section-title">🧳 行李包（点物品取出）</div>
          ${bagGrid}`;
      }
      travelHtml = `
        ${travel.status === 'ready' ? `<div class="pet-travel-banner">🧳 行李已就绪（${travelBagCount} 件），下次跨天结算时出发</div>` : ''}
        ${packHtml}
        <div class="pet-actions"><button class="btn" id="petTravelOpen" type="button">${this._petPackOpen ? '收起打包' : '🎒 收拾行李'}</button></div>`;
    }

    // 今日特供（v3.26.0：LLM 生成的当日限定，上架 3 天后下架）
    const shelfStart = StatsManager._shiftDate(todayStr, -2);
    const specials = customItems.filter(i => i.source === 'daily' && i.buyable && i.date >= shelfStart);
    const specialsHtml = specials.length === 0
      ? '<div class="pet-inv-empty">今天还没有特供 — 明天结算后上架新品</div>'
      : `<div class="pet-shop-grid">${this._petItemGrid(specials, inv, 'shop')}</div>`;

    // 明信片区（最近 3 张，最新在前）
    const postcardHtml = postcards.length === 0
      ? '<div class="pet-inv-empty">还没有明信片 — 它去旅行时会寄回来哦</div>'
      : postcards.slice(0, 3).map(c => `
        <div class="pet-postcard">
          <div class="pet-postcard-head">${c.icon} ${escapeHtml(PetManager.getDestination(c.destination)?.name || c.destination)} · ${escapeHtml(c.date)}</div>
          <div class="pet-postcard-text">${escapeHtml(c.text)}</div>
        </div>`).join('') + (postcards.length > 3 ? `<div class="pet-log-more">共 ${postcards.length} 张，仅显示最近 3 张</div>` : '');

    const traveling = travel.status === 'traveling';
    contentEl.innerHTML = `
      <div class="pet-stage">
        <div class="pet-stage-emoji ${emojiCls}">${emoji}</div>
        <div class="pet-stage-bubble">${bubble}</div>
        ${levelBar}
      </div>
      <div class="pet-stats">
        ${this._petStatRow('饱食', s.hunger)}
        ${this._petStatRow('清洁', s.clean)}
        ${this._petStatRow('心情', s.mood)}
        ${this._petStatRow('健康', s.health)}
      </div>
      ${sickBanner}
      ${travelHtml}
      <div class="pet-actions">
        <button class="btn" id="petFreePlayBtn" type="button" ${traveling ? 'disabled title="旅行中摸不到它"' : ''}>${traveling ? '🎒 旅行中…' : '🫳 摸摸头（每日 3 次）'}</button>
      </div>
      <div class="pet-section-title">🎒 背包（点物品使用）</div>
      ${invHtml}
      <div class="pet-section-title">✨ 今日特供（限时 3 天）</div>
      ${specialsHtml}
      <div class="pet-section-title">🛒 轻币商店（余额 🪙 ${state.coins}）</div>
      <div class="pet-shop-grid">${this._petItemGrid(PetManager.SHOP.filter(i => !i.onlyTravel), inv, 'shop')}</div>
      <div class="pet-section-title">📮 明信片（${postcards.length}）</div>
      ${postcardHtml}
      <div class="pet-section-title">📖 成长日志</div>
      ${diaryHtml}
      ${logHtml}`;
  }

  // 宠物面板事件委托（内容区动态重绘，按钮统一在此分发）
  async _onPetContentClick(e) {
    const speciesBtn = e.target.closest('[data-pet-species]');
    if (speciesBtn) {
      this._petSetupSpecies = speciesBtn.dataset.petSpecies;
      await this._renderPetPanel();
      return;
    }
    if (e.target.closest('#petSetupConfirm')) {
      const nameInput = document.getElementById('petNameInput');
      try {
        const { state, created } = await this.petManager.createPet(this._petSetupSpecies || 'chick', nameInput ? nameInput.value : '');
        if (created) {
          this.showToast('🐾 领养成功', `${state.name} 已加入你的减肥之旅`, 'success');
          await this._renderPetPanel();
        }
      } catch (err) {
        this.showToast('领养失败', err.message, 'error');
      }
      return;
    }
    if (e.target.closest('#petFreePlayBtn')) {
      const r = await this.petManager.freePlay();
      this.showToast(r.success ? '🫳 摸了摸头' : '今天先到这里', r.message, r.success ? 'success' : 'info');
      return;
    }
    if (e.target.closest('#petComeBackBtn')) {
      const r = await this.petManager.comeBack();
      this.showToast(r.success ? '🏠 回家啦' : '它不在外面', r.message, r.success ? 'success' : 'info');
      return;
    }
    // 旅行（v3.24.0）：展开/收起打包视图 + 装包/取出
    if (e.target.closest('#petTravelOpen')) {
      this._petPackOpen = !this._petPackOpen;
      await this._renderPetPanel();
      return;
    }
    const packBtn = e.target.closest('[data-pack]');
    if (packBtn) {
      const r = await this.petManager.packBag(packBtn.dataset.pack);
      this.showToast(r.success ? '🧳 装好了' : '没装上', r.message, r.success ? 'success' : 'info');
      return;
    }
    const unpackBtn = e.target.closest('[data-unpack]');
    if (unpackBtn) {
      const r = await this.petManager.unpackBag(unpackBtn.dataset.unpack);
      this.showToast(r.success ? '取出了' : '没取出来', r.message, r.success ? 'success' : 'info');
      return;
    }
    const useBtn = e.target.closest('[data-inv]');
    if (useBtn) {
      const r = await this.petManager.useItem(useBtn.dataset.inv);
      this.showToast(r.success ? '✅' : '没用上', r.message, r.success ? 'success' : 'info');
      return;
    }
    const buyBtn = e.target.closest('[data-shop]');
    if (buyBtn) {
      const r = await this.petManager.buy(buyBtn.dataset.shop);
      this.showToast(r.success ? '🛒 买到啦' : '没买成', r.message, r.success ? 'success' : 'info');
      return;
    }
  }

  // ===== 修仙系统（v3.27.0，与宠物系统解耦并行）=====

  _registerCultivationCallbacks() {
    // cultivation_status — AI 查询修行状态（摘要行同时用于 buildSystemPrompt 动态注入）
    this.llmService.onGetCultivationStatus = async () => {
      const state = await this.cultManager.getState();
      if (!state) return null;
      const realm = CultivationManager.realmOfState(state);
      const speed = CultivationManager.speedMultiplier(state);
      return {
        daoName: state.daoName,
        root: state.root,
        aptitude: state.aptitude,
        realm: realm.name,
        subName: realm.subName,   // 小境界（v3.29.0：初期/中期/后期/大圆满）
        fullName: realm.fullName,
        level: realm.level,
        exp: state.exp,
        nextExp: realm.nextExp,
        stones: state.stones,
        mind: state.mind,
        demon: state.demon,
        injured: state.injured,
        dead: state.dead,
        streak: state.streak,
        reincarnations: state.reincarnations,
        background: state.background || null,
        inventory: state.inventory,
        lifeDoc: await this.cultManager.getLifeDoc(), // 本世生平（v3.28.0，AI 可引用剧情）
        yesterdayLog: await this._cultYesterdayLog(), // 近日修行纪事（v3.30.0，系统 prompt 注入）
        summary: await this.cultManager.summaryLine()
      };
    };

    // cultivation_explore — AI 代用户探索洞府（消耗每日次数，天道裁定吉凶）
    this.llmService.onCultivationExplore = async () => this._doCultivateExplore(true);

    // cultivation_mood — AI 在对话中即时裁定心境（v3.30.0）：幅度由系统定，每日 |delta| 封顶
    this.llmService.onCultivationMood = async (args) => {
      const res = await this.cultManager.applyMoodEvents(
        [{ type: args && args.type, reason: args && args.reason }],
        null,
        'realtime'
      );
      if (res.skipped === 'rt_cap') return '今日心境牵动额度已尽，明日再叙。（数值不再变化）';
      if (res.skipped === 'dead') return '道友真灵已入轮回，转世后再受心境牵动。';
      if (!res.applied.length) return '心境无波澜。（未产生数值变化）';
      return `${res.summary}${res.demonBursted ? ' 心魔爆发，修为倒退！' : ''}`;
    };

    // 数据变化 → 刷新修仙面板
    this.cultManager.onChangeCallback = () => this._refreshCultPanelIfOpen();
  }

  // 打卡后机缘判定（v3.27.0；v3.28.0 改本地掷签定档 + LLM 档内编剧情）：25% 概率、日限 2 次
  async _maybeTriggerFortune() {
    const cfg = (window.QINGBAN_SETTINGS && window.QINGBAN_SETTINGS.settlement) || {};
    if (cfg.cultFortune === false) return;
    try {
      const gate = await this.cultManager.rollFortuneGate();
      if (!gate.triggered) return;
      const parsed = await this._generateFortune(gate.tier);
      const applied = await this.cultManager.applyFortune(parsed, gate.tier);
      if (applied && applied.breakthroughReady) {
        const realm = await this.cultManager.breakthroughByFortune((applied.narrative || '一朝顿悟').slice(0, 20));
        if (realm) this.showToast('🌟 顿悟突破', `机缘所致，直入${realm.name}境！`, 'success');
      }
    } catch (e) {
      console.warn('[Cultivation] 机缘判定失败（静默）:', e.message);
    }
  }

  // 近 2 天习惯遵守摘要（机缘/洞府裁定 prompt 素材：好习惯多则吉档自然多）
  async _cultHabitDigest() {
    try {
      const habits = await this.habitManager.getHabits();
      if (habits.length === 0) return '（用户未设置习惯）';
      const checkins = JSON.parse((await this.fm.readFile('.meta/habit-checkins.json')) || '[]');
      const today = this.chatManager.getEffectiveToday();
      const parts = [];
      for (const d of [today, StatsManager._shiftDate(today, -1)]) {
        const done = new Set(checkins.filter(c => c.date === d).map(c => c.habitId));
        parts.push(`${d}：完成 ${done.size}/${habits.length}`);
      }
      return parts.join('；');
    } catch (_) {
      return '（习惯数据缺失）';
    }
  }

  // 昨日修行日志摘要（v3.30.0：系统 prompt「近日修行纪事」素材；无则 null）
  async _cultYesterdayLog() {
    try {
      const yesterday = StatsManager._shiftDate(this.chatManager.getEffectiveToday(), -1);
      const text = await this.fm.readFile(`cultivation/${yesterday}.md`);
      if (!text) return null;
      return String(text).replace(/^---\s*date:[^\n]*\n---\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 200) || null;
    } catch (_) {
      return null;
    }
  }

  // 近 2 天聊天要点（v3.30.0：机缘/洞府/生平剧情的生活意象素材；缺失静默降级为空串）
  // 来源：chat/昨日.md + chat/前日.md（各截 250 字）+ 当日内存用户消息（截 300 字）
  async _cultChatDigest() {
    try {
      const today = this.chatManager.getEffectiveToday();
      const parts = [];
      for (const d of [StatsManager._shiftDate(today, -1), StatsManager._shiftDate(today, -2)]) {
        try {
          const text = await this.fm.readFile(`chat/${d}.md`);
          if (text) parts.push(`${d}：${String(text).replace(/^---\s*date:[^\n]*\n---\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 250)}`);
        } catch (_) {}
      }
      // 当日聊天（日结摘要未生成，直接从内存取用户消息文本）
      try {
        const history = (this.chatManager && this.chatManager.history) || [];
        const todayMsgs = history
          .filter(m => m && m.role === 'user' && m.content)
          .slice(-6)
          .map(m => String(m.content).replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        if (todayMsgs.length) parts.push(`今日聊天：${todayMsgs.join('；').slice(0, 300)}`);
      } catch (_) {}
      return parts.join('\n');
    } catch (_) {
      return '';
    }
  }

  // LLM 天道裁定机缘（v3.28.0：档位已由掷签决定，LLM 在档内编剧情与具体数值）；失败返回档内兜底
  // v3.30.0：剧情主体自由创作，近日聊天要点仅作意象呼应素材
  async _generateFortune(tier = 'plain') {
    const state = await this.cultManager.getState();
    if (!state || !this.llm || !this.llm.chat) return { tier, narrative: CultivationManager.fortuneFallbackText(tier) };
    const root = CultivationManager.rootDef(state.root);
    const apt = CultivationManager.aptitudeDef(state.aptitude);
    const habitDigest = await this._cultHabitDigest();
    const chatDigest = await this._cultChatDigest();
    const range = CultivationManager.FORTUNE_TIER_RANGES[tier] || CultivationManager.FORTUNE_TIER_RANGES.plain;
    const tierNames = { great: '大吉', good: '吉', plain: '平', bad: '凶', none: '无波澜' };
    const extraFields = tier === 'great'
      ? `,"breakthrough": "仅在修为圆满且剧情确为灌顶/顿悟级大机缘时为 true"\n,"item": {"name":"4-8字丹药名","icon":"一个emoji","kind":"pill","effect":"exp","effectValue":"5-30","desc":"一句来历（20字内）"}`
      : (tier === 'good' ? `,"item": {"name":"4-8字丹药名","icon":"一个emoji","kind":"pill","effect":"exp","effectValue":"5-30","desc":"一句来历（20字内）"}` : '');
    const sys = `你是修真世界的"天道"。此次机缘的吉凶档位已由天道掷签定为「${tierNames[tier] || tier}」，你负责在这一档内编写具体的机缘剧情。
输出 JSON（不要 code fence、不要解释）：
{"stones": "灵石变化 ${range.stones[0]}~${range.stones[1]}（档内整数）",
 "exp": "修为变化 ${range.exp[0]}~${range.exp[1]}（档内整数）",
 "narrative": "60-100 字的剧情：具体人物/地点/经过（如路过茶棚听散修论道、悬崖下拾得残剑、被仇家尾随讹诈等），有画面感，贴合本档吉凶"${extraFields}}
要求：
1. 剧情主体尽情自由创作，要精彩曲折像小说片段（偶遇/反转/伏笔皆可），不要泛泛而谈
2. 用户近日生活要点仅作意象呼应素材（如连日应酬→酒肆遇仙、加班深夜→夜访古洞），一两笔点化即可，切忌照搬叙述日常
3. 数值必须落在本档范围内。`;
    const user = `修行者：${state.daoName}（${root.label}·${apt.label}），第${state.level}境，修为 ${state.exp}，灵石 ${state.stones}，道心 ${state.mind}，心魔 ${state.demon}。
近 2 天习惯遵守：${habitDigest}
${chatDigest ? `近日用户生活要点（仅作意象呼应素材，勿照搬）：\n${chatDigest}\n` : ''}
档位：${tierNames[tier] || tier}。请编写此次机缘剧情（输出 JSON）：`;
    try {
      const resp = await this.llm.chat(
        [{ role: 'system', content: sys }, { role: 'user', content: user }],
        null,
        { task: 'cult_fortune' }
      );
      const obj = CultivationManager.extractJson(resp && resp.content);
      return obj ? { tier, ...obj } : { tier, narrative: CultivationManager.fortuneFallbackText(tier) };
    } catch (_) {
      return { tier, narrative: CultivationManager.fortuneFallbackText(tier) };
    }
  }

  // LLM 天道裁定洞府探索（v3.28.0：档位已由掷签决定，LLM 在档内编剧情与具体数值）；失败返回档内兜底
  // v3.30.0：剧情主体自由创作，近日聊天要点仅作意象呼应素材
  async _generateExploreResult(tier = 'plain') {
    const state = await this.cultManager.getState();
    if (!state || !this.llm || !this.llm.chat) return { tier, stones: 0, exp: 0, injuryDays: tier === 'bad' ? 1 : 0, narrative: CultivationManager.exploreFallbackText(tier) };
    const habitDigest = await this._cultHabitDigest();
    const chatDigest = await this._cultChatDigest();
    const range = CultivationManager.EXPLORE_TIER_RANGES[tier] || CultivationManager.EXPLORE_TIER_RANGES.plain;
    const tierNames = { great: '大吉', good: '吉', plain: '平', bad: '凶' };
    const extraFields = tier === 'great'
      ? `,"pillKey": "偶得突破丹时给 key（zhuji筑基丹/ningjin凝金丹/huaying化婴丹/huashen化神丹/hedao合道丹/dacheng大乘丹/dujie渡劫丹/dengxian登仙丹/jinxian金仙丹），一般不给"\n,"breakthrough": "仅在修为圆满且剧情为得灌顶级传承时为 true"\n,"item": {"name":"4-8字丹药名","icon":"一个emoji","kind":"pill","effect":"exp","effectValue":"5-30","desc":"一句来历（20字内）"}`
      : (tier === 'good' ? `,"item": {"name":"4-8字丹药名","icon":"一个emoji","kind":"pill","effect":"exp","effectValue":"5-30","desc":"一句来历（20字内）"}` : '');
    const sys = `你是修真世界的"天道"。此次洞府探索的吉凶档位已由天道掷签定为「${tierNames[tier] || tier}」，你负责在这一档内编写洞府见闻剧情。
输出 JSON（不要 code fence、不要解释）：
{"stones": "灵石收获 ${range.stones[0]}~${range.stones[1]}（档内整数）",
 "exp": "修为变化 ${range.exp[0]}~${range.exp[1]}（档内整数）",
 "injuryDays": "伤势天数 ${range.injury[0]}~${range.injury[1]}（档内整数）",
 "narrative": "80-120 字的洞府剧情：洞府来历/禁制/所遇所见的画面感（如大雾深处的无名洞府、坐化的古修遗蜕、灵药园、残阵反噬等），贴合本档吉凶"${extraFields}}
要求：
1. 剧情主体尽情自由创作，有探索的悬念与转折，像小说片段，不要泛泛而谈
2. 用户近日生活要点仅作意象呼应素材（如连日应酬→酒肆遇仙、加班深夜→夜访古洞），一两笔点化即可，切忌照搬叙述日常
3. 数值必须落在本档范围内。`;
    const user = `修行者：第${state.level}境，修为 ${state.exp}，道心 ${state.mind}，心魔 ${state.demon}，${state.injured > 0 ? `重伤中（${state.injured} 天），` : ''}灵石 ${state.stones}。
近 2 天习惯遵守：${habitDigest}
${chatDigest ? `近日用户生活要点（仅作意象呼应素材，勿照搬）：\n${chatDigest}\n` : ''}
档位：${tierNames[tier] || tier}。请编写此次洞府探索剧情（输出 JSON）：`;
    try {
      const resp = await this.llm.chat(
        [{ role: 'system', content: sys }, { role: 'user', content: user }],
        null,
        { task: 'cult_explore' }
      );
      const obj = CultivationManager.extractJson(resp && resp.content);
      return obj ? { tier, ...obj } : { tier, stones: 0, exp: 0, injuryDays: tier === 'bad' ? 1 : 0, narrative: CultivationManager.exploreFallbackText(tier) };
    } catch (_) {
      return { tier, stones: 0, exp: 0, injuryDays: tier === 'bad' ? 1 : 0, narrative: CultivationManager.exploreFallbackText(tier) };
    }
  }

  // LLM 生成渡劫成功天地异象（纯文案）；失败返回 null 走默认
  async _generateTribulationOmen(realmName) {
    if (!this.llm || !this.llm.chat) return null;
    try {
      const sys = `你是修真世界的史官，为一场渡劫成功写一句天地异象（20字内，恢弘凝练，只输出这一句，不要引号/解释）。`;
      const user = `修行者渡劫成功，晋级${realmName}境。请写异象：`;
      const resp = await this.llm.chat(
        [{ role: 'system', content: sys }, { role: 'user', content: user }],
        null,
        { task: 'cult_omen' }
      );
      const text = ((resp && resp.content) || '').trim().slice(0, 40);
      return text.length >= 4 ? text : null;
    } catch (_) {
      return null;
    }
  }

  // LLM 生成转世家世背景（text + perk 白名单，v3.28.0 携前世概要续因果）；失败返回 null 走模板
  // v3.30.0：强戏剧开局 — 每一世开场即小说主角式际遇
  async _generateBackground(reincarnations, prevSummary = '') {
    if (!this.llm || !this.llm.chat) return null;
    try {
      const sys = `你是轮回司的执笔，为身死道消后转世重修的修行者安排这一世的家世背景。输出 JSON（不要 code fence）：
{"text": "这一世，你转世为……（40-80字，小说主角式的强戏剧开局：身世之谜/灭门遗孤/隐世血脉/宿敌转世/落魄天才/被夺气运等，任选其一尽情发挥），最好与前世的因果隐约呼应",
 "perk": "家世带来的一个小助益，四选一：stones20 开局灵石+20 / speed3 修行速度+3% / explore1 洞府探索每日+1次 / fortune1 机缘每日+1次"}`;
      const user = `这是修行者第 ${reincarnations + 1} 世重修。${prevSummary ? `前世概要：${prevSummary}\n` : ''}请安排这一世的家世开局（输出 JSON）：`;
      const resp = await this.llm.chat(
        [{ role: 'system', content: sys }, { role: 'user', content: user }],
        null,
        { task: 'cult_background' }
      );
      const obj = CultivationManager.extractJson(resp && resp.content);
      return obj ? CultivationManager.sanitizeBackground(obj) : null;
    } catch (_) {
      return null;
    }
  }

  // LLM 每日续写本世生平档案（v3.28.0；v3.30.0 改"小说连载制"）：聊天生活是灵感种子，想象力是主料
  // 返回 true 表示已更新；失败返回 false（静默跳过，宁缺毋滥）
  async _generateCultLife(yesterdayDate) {
    if (!this.llm || !(this._settlementRun ? this._settlementLlm : this.llm).chat) return false;
    const state = await this.cultManager.getState();
    if (!state) return false;
    const lifeDoc = await this.cultManager.getLifeDoc();
    const dayLog = (await this.fm.readFile(`cultivation/${yesterdayDate}.md`)) || '（昨日无修行动态）';
    const chatDigest = ((await this.fm.readFile(`chat/${yesterdayDate}.md`)) || '').replace(/^---\s*date:[^\n]*\n---\s*/, '').trim().slice(0, 600);
    const sys = `你是修真世界的说书人，为一位修行者将其"本世生平档案"（Markdown）写成精彩的修仙小说连载。基于旧档案、昨日修行事件与昨日生活随笔，输出合并更新后的完整档案（不要 code fence、不要解释）。
素材优先级：
1. 旧档案中的人物/因果/未收伏笔（必须延续，不得弃坑）
2. 昨日修行事件（渡劫/机缘/心魔/洞府/心境裁定，是大事件素材，笔法郑重）
3. 昨日用户生活随笔（仅作灵感种子，一两笔点化即可：加班→红尘炼心斩俗念、聚餐→麻辣灵膳淬体、通勤→御剑赶路既视感；切忌流水账复述日常）
创作要求：
1. 保持原有分段结构（家世信息行 + ## 修行纪事 / ## 人物与因果 / ## 心境感悟）
2. 「修行纪事」按日期追加条目（日期前缀，一条一行，最多保留近 15 条），每则有画面感与转折；渡劫/身死/顿悟等大事件单独成章
3. 可自由虚构同门/散修/宿敌/前辈等人物推进剧情；每 3-5 日埋一个新伏笔或推进一条因果线
4. 「人物与因果」记录遇到的人物与结下的因果（最多 6 条）；「心境感悟」写一两句当下心境，与当集剧情呼应
5. 全文不超过 1200 字，语言凝练有古风，像真正的传记小说
底线约束：剧情可尽情虚构，但修为/灵石/境界等数值一律以上方"当前状态"为准，不得在文中虚构数值。`;
    const user = `## 当前档案（第 ${state.reincarnations + 1} 世）
${lifeDoc ? lifeDoc.text.slice(0, 2500) : '（暂无）'}

## 昨日修行动态（${yesterdayDate}）
${dayLog.slice(0, 1200)}

## 昨日用户生活随笔（chat 摘要，仅作灵感种子）
${chatDigest || '（昨日无对话记录）'}

## 当前状态
${CultivationManager.realmOfState(state).fullName}（第${state.level}境），修为 ${state.exp}，道心 ${state.mind}，心魔 ${state.demon}。

请输出合并更新后的完整档案 Markdown：`;
    try {
      const resp = await (this._settlementRun ? this._settlementLlm : this.llm).chat(
        [{ role: 'system', content: sys }, { role: 'user', content: user }],
        null,
        { task: 'cult_life' }
      );
      const text = ((resp && resp.content) || '').trim();
      if (text.length < 50) return false;
      return await this.cultManager.saveLifeDoc(text.replace(/^```(?:markdown)?\s*|\s*```$/g, ''));
    } catch (e) {
      console.warn('[CultLife] 生平续写失败:', e.message);
      return false;
    }
  }

  // LLM 心境裁定（v3.30.0）：读昨日聊天摘要 + 昨日修行日志 → 心境事件（类型白名单，delta 由系统定）
  // v3.30.1：只产出事件不套用（套用收口在结算步骤内，_stepTimeout 超时重试无副作用）；失败/无聊天内容返回 null
  async _generateMoodEvents(yesterdayDate) {
    if (!this.llm || !(this._settlementRun ? this._settlementLlm : this.llm).chat) return null;
    const state = await this.cultManager.getState();
    if (!state) return null;
    const chatDigest = ((await this.fm.readFile(`chat/${yesterdayDate}.md`)) || '').replace(/^---\s*date:[^\n]*\n---\s*/, '').trim().slice(0, 800);
    if (!chatDigest) return null; // 心境裁定以聊天内容为依据，无聊天则跳过（习惯遵守已有 tickDaily 管）
    const dayLog = ((await this.fm.readFile(`cultivation/${yesterdayDate}.md`)) || '').replace(/^---\s*date:[^\n]*\n---\s*/, '').trim().slice(0, 400);
    const moodDesc = Object.entries(CultivationManager.MOOD_TYPES).map(([k, v]) => `${k}=${v.label}`).join(' / ');
    const sys = `你是修真世界的"心镜"，照见修行者昨日的心境起伏。基于其昨日与 AI 助手的对话摘要与修行日志，裁定昨日值得记录的 0-3 个心境事件。
输出 JSON（不要 code fence、不要解释）：
{"events": [{"type": "五选一：${moodDesc}", "reason": "12字内，依据对话中的具体言行（如'夜宵暴食''坚持晨跑''工作高压'）"}]}
要求：
1. 仅当对话/日志中确有对应言行时才给出事件，无则输出 {"events": []}；宁缺毋滥
2. 最多 3 个，同类型只取最显著一个；reason 必须落在对话证据上，不得虚构
3. 你只定类型与理由，数值由系统裁定`;
    const user = `修行者：${state.daoName}，第${state.level}境，当前道心 ${state.mind}、心魔 ${state.demon}。
## 昨日对话摘要（${yesterdayDate}）
${chatDigest}

## 昨日修行日志
${dayLog || '（昨日无修行动态）'}

请裁定昨日心境事件（输出 JSON）：`;
    try {
      const resp = await (this._settlementRun ? this._settlementLlm : this.llm).chat(
        [{ role: 'system', content: sys }, { role: 'user', content: user }],
        null,
        { task: 'cult_mood' }
      );
      const obj = CultivationManager.extractJson(resp && resp.content);
      if (!obj) return null;
      return CultivationManager.sanitizeMoodEvents(obj);
    } catch (e) {
      console.warn('[CultMood] 心境裁定失败:', e.message);
      return null;
    }
  }

  // 洞府探索主流程（v3.28.0：本地掷签定档 → LLM 档内编剧情）：消耗次数 → 套用结果 → 顿悟突破联动
  async _doCultivateExplore(fromAI = false) {
    const gate = await this.cultManager.consumeExplore();
    if (!gate.success) {
      return fromAI ? gate : this.showToast('🏺 探索失败', gate.message, 'info');
    }
    const tier = CultivationManager.rollExploreTier();
    const parsed = await this._generateExploreResult(tier);
    const applied = await this.cultManager.applyExploreResult(parsed, tier);
    if (applied && applied.breakthroughReady) {
      const realm = await this.cultManager.breakthroughByFortune((applied.narrative || '得前辈传承').slice(0, 20));
      if (realm) this.showToast('🌟 顿悟突破', `洞府机缘，直入${realm.name}境！`, 'success');
    }
    if (!fromAI) await this._renderCultPanel();
    return { success: true, applied };
  }

  // 打开修仙面板（顶栏按钮）
  async showCultPanel() {
    this._cultLifeExpanded = false; // v3.30.2：每次打开重置生平卡展开态
    document.getElementById('cultOverlay').style.display = 'flex';
    await this._renderCultPanel();
  }

  async _refreshCultPanelIfOpen() {
    const overlay = document.getElementById('cultOverlay');
    if (overlay && overlay.style.display === 'flex') await this._renderCultPanel();
  }

  _cultStatRow(label, val, invert = false) {
    // invert=true 时数值越高越危险（心魔）：<30 绿、<60 黄、否则红
    const cls = invert
      ? (val >= 80 ? 'bad' : val >= 50 ? 'warn' : '')
      : (val < 30 ? 'bad' : val < 60 ? 'warn' : '');
    return `<div class="cult-stat"><span class="cult-stat-label">${label}</span><div class="cult-stat-bar"><div class="cult-stat-fill ${cls}" style="width:${val}%"></div></div><span class="cult-stat-val">${val}</span></div>`;
  }

  // 物品网格（mode: shop 购买 / inv 使用）
  _cultItemGrid(items, bag, mode) {
    return items.map(i => {
      const count = bag[i.key] || 0;
      const effect = i.breakthrough ? `突破${CultivationManager.REALMS[i.breakthrough - 1]}`
        : i.effect === 'heal' ? '疗伤'
        : i.effect === 'demon' ? `心魔${i.effectValue}`
        : `修为+${i.effectValue}`;
      const label = mode === 'shop'
        ? `<div class="cult-item-price">💎 ${i.price}</div>`
        : `<div class="cult-item-count">×${count}</div>`;
      return `<button class="${mode === 'shop' ? 'cult-shop-item' : 'cult-inv-item'}" data-cult-${mode}="${i.key}" type="button" title="${escapeHtml(i.name)}（${effect}）${i.desc ? ' ' + escapeHtml(i.desc) : ''}">
        <div class="cult-item-icon">${i.icon}</div>
        <div class="cult-item-name">${escapeHtml(i.name)}</div>
        <div class="cult-item-effect">${effect}</div>
        ${label}
      </button>`;
    }).join('');
  }

  async _renderCultPanel() {
    const summaryEl = document.getElementById('cultSummary');
    const contentEl = document.getElementById('cultContent');
    let state;
    try {
      state = await this.cultManager.getState();
    } catch (e) {
      summaryEl.textContent = '修行数据读取失败';
      contentEl.innerHTML = `<div class="cult-setup"><div class="cult-setup-note">读取失败：${escapeHtml(e.message)}<br>请重启应用重试。</div></div>`;
      return;
    }

    // ===== 首次引导：选灵根 + 取道号 =====
    if (!state) {
      summaryEl.textContent = '还未踏上仙途';
      const active = this._cultSetupRoot || CultivationManager.ROOTS[0].key;
      const prevInput = document.getElementById('cultNameInput');
      const prevName = prevInput ? prevInput.value : '';
      contentEl.innerHTML = `
        <div class="cult-setup">
          <div class="cult-setup-title">踏入仙途</div>
          <div class="cult-setup-note">你的减肥日常就是修行：打卡=吐纳、运动=打坐炼体、三餐=服用灵膳、称重=内视探脉，皆有修为；洞府探索与渡劫亦记活跃。<br>连续修行提升修行速度；破戒会滋生心魔，心魔爆发修为倒退。修为圆满后服突破丹渡劫，越到高境越难——身死道消亦可转世重修，灵根资质世世相随。</div>
          <div class="cult-section-title">选择灵根（亲和行为修为 +25%）</div>
          <div class="cult-root-picker">
            ${CultivationManager.ROOTS.map(r => `<button class="cult-root-option ${r.key === active ? 'active' : ''}" data-cult-root="${r.key}" type="button"><span class="cult-root-emoji">${r.icon}</span><span class="cult-root-label">${r.label}</span><span class="cult-root-affinity">${r.affinityLabel}</span></button>`).join('')}
          </div>
          <div class="settings-row cult-setup-input">
            <input type="text" class="settings-input" id="cultNameInput" placeholder="取个道号（最多 8 字）" maxlength="8" value="${escapeHtml(prevName)}">
          </div>
          <button class="btn accent" id="cultSetupConfirm" type="button">踏入仙途</button>
        </div>`;
      return;
    }

    const root = CultivationManager.rootDef(state.root);
    const apt = CultivationManager.aptitudeDef(state.aptitude);
    const realm = CultivationManager.realmOfState(state);
    const speed = CultivationManager.speedMultiplier(state);
    const speedPct = `${speed >= 1 ? '+' : ''}${Math.round((speed - 1) * 100)}%`;
    summaryEl.textContent = `☯ ${state.daoName} · 第${realm.level}境 ${realm.name} · 💎 ${state.stones} 灵石`;

    // ===== 身死 → 转世卡 =====
    if (state.dead) {
      contentEl.innerHTML = `
        <div class="cult-death-card">
          <div class="cult-death-emoji">☠️</div>
          <div class="cult-setup-title">${escapeHtml(state.daoName)} 身死道消</div>
          <div class="cult-death-note">天雷灭体，真灵不灭，遁入轮回。<br>${root.icon}${root.label}·${apt.label}资质将随真灵转世继承（第 ${(state.reincarnations || 0) + 1} 世，悟性 +${(state.reincarnations || 0) * 5}% → +${((state.reincarnations || 0) + 1) * 5}%）。</div>
          <button class="btn accent" id="cultReincarnateBtn" type="button">♻️ 转世重修</button>
        </div>`;
      return;
    }

    // ===== 主面板 =====
    const burst = state.demon >= CultivationManager.DEMON_BURST;
    const emojiCls = burst ? 'sick' : state.injured > 0 ? 'dirty' : state.mind < 30 ? 'mood-low' : '';
    const bubble = burst ? '心魔噬体，道心失守！'
      : state.injured > 0 ? `重伤调息中（${state.injured} 天），收益减半…`
      : realm.nextExp !== null && state.exp >= realm.nextExp ? '修为圆满，可渡劫突破！'
      : state.mind < 30 ? '道心浮动，需静心守律…'
      : (state.streak || 0) >= 3 ? '灵气运转，渐入佳境。'
      : '修行如常，日拱一卒。';
    const levelBar = realm.nextExp === null
      ? `<div class="cult-level-row"><span class="cult-level-name">第${realm.level}境 ${realm.fullName}</span><div class="cult-level-bar"><div class="cult-level-fill" style="width:100%"></div></div><span class="cult-level-next">金仙圆满</span></div>`
      : `<div class="cult-level-row"><span class="cult-level-name">第${realm.level}境 ${realm.fullName}</span><div class="cult-level-bar"><div class="cult-level-fill" style="width:${Math.round(realm.progress * 100)}%"></div></div><span class="cult-level-next">修为 ${state.exp}/${realm.nextExp}</span></div>`;

    // 突破区
    const bt = await this.cultManager.getBreakthroughInfo();
    let btHtml = '';
    if (bt && !bt.maxed) {
      if (bt.full) {
        btHtml = bt.pill && bt.pill.have
          ? `<div class="cult-bt-card"><div class="cult-bt-info">⚡ 修为圆满，${bt.pill.icon}${bt.pill.name}已在手，可引动天劫冲击${CultivationManager.REALMS[bt.level]}境（成功率随境界递减，失败重伤、极罕见身死道消）</div><button class="btn accent" id="cultBreakthroughBtn" type="button">⚡ 渡劫突破</button></div>`
          : `<div class="cult-bt-card"><div class="cult-bt-info">⚡ 修为圆满！渡劫需服用${bt.pill ? `${bt.pill.icon}${bt.pill.name}（坊市 ${bt.pill.price} 灵石）` : '突破丹'}——机缘/洞府也可能直接顿悟突破</div></div>`;
      } else {
        btHtml = `<div class="cult-bt-card"><div class="cult-bt-info">🧘 修为 ${state.exp}/${bt.nextExp}，圆满后服丹渡劫方可突破${CultivationManager.REALMS[bt.level]}境</div></div>`;
      }
    } else if (bt && bt.maxed) {
      btHtml = `<div class="cult-bt-card"><div class="cult-bt-info">🌟 已证金仙，大道圆满</div></div>`;
    }

    // 洞府探索
    const exploreLimit = CultivationManager.EXPLORE_DAILY_LIMIT + (state.background && state.background.perk === 'explore1' ? 1 : 0);
    const exploreUsed = (state.behavior && state.behavior.date === this.chatManager.getEffectiveToday()) ? state.behavior.explore : 0;
    const exploreLeft = Math.max(0, exploreLimit - exploreUsed);
    const exploreHtml = `<div class="cult-explore-row"><button class="btn" id="cultExploreBtn" type="button" ${exploreLeft <= 0 ? 'disabled' : ''}>🏺 探索洞府（剩 ${exploreLeft} 次）</button><span class="cult-explore-hint">吉凶由天道裁定，有好有坏</span></div>`;

    // 机缘/洞府见闻流（近 5 条）
    const fortuneLogs = (state.log || []).filter(l => ['fortune', 'explore', 'breakthrough', 'tribulation'].includes(l.type)).slice(-5).reverse();
    const fortuneHtml = fortuneLogs.length === 0
      ? '<div class="cult-inv-empty">尚无机缘 — 打卡有概率触发机缘，境界越高越精彩</div>'
      : `<div class="cult-fortune-list">${fortuneLogs.map(l => `<div class="cult-fortune-item">${escapeHtml(l.text)}</div>`).join('')}</div>`;

    // 储物袋与坊市
    const inv = state.inventory || {};
    const invCount = Object.values(inv).reduce((a, b) => a + (b || 0), 0);
    const customItems = await this.cultManager.getCustomItems();
    const allItems = CultivationManager.SHOP.concat(customItems);
    const invItems = allItems.filter(i => (inv[i.key] || 0) > 0);
    const invHtml = invCount === 0
      ? '<div class="cult-inv-empty">储物袋空空如也 — 机缘/洞府可得丹药，坊市可用灵石购买</div>'
      : `<div class="cult-inv-grid">${this._cultItemGrid(invItems, inv, 'inv')}</div>`;

    // 修行日志（近 8 条）
    const logs = (state.log || []).slice(-8).reverse();
    const logHtml = logs.length === 0
      ? '<div class="cult-log"><div class="cult-log-item">暂无动态</div></div>'
      : `<div class="cult-log">${logs.map(l => `<div class="cult-log-item">${l.time} ${escapeHtml(l.text)}</div>`).join('')}</div>${state.log.length > 8 ? '<div class="cult-log-more">仅显示最近 8 条</div>' : ''}`;

    // 本世生平档案（v3.28.0：每一世一个文档，每日结算由 LLM 续写；v3.30.2：展开态存实例标志，面板重渲染不丢）
    const lifeDoc = await this.cultManager.getLifeDoc();
    this._lifeDocFull = (lifeDoc && lifeDoc.text) || '';
    const lifeLong = this._lifeDocFull.length > 500;
    const lifeExpanded = !!this._cultLifeExpanded && lifeLong;
    const lifeHtml = (lifeDoc && lifeDoc.text)
      ? `<div class="cult-life-card" id="cultLifeCard" role="button" tabindex="0" title="${lifeExpanded ? '点击收起' : '点击展开全文'}"><div class="cult-life-title">📜 第 ${(state.reincarnations || 0) + 1} 世生平 <span class="cult-life-path">${escapeHtml(lifeDoc.path)}</span></div><div class="cult-life-text ${lifeExpanded ? 'expanded' : ''}" id="cultLifeText">${escapeHtml(lifeExpanded ? this._lifeDocFull : this._lifeDocFull.slice(0, 500) + (lifeLong ? '…' : ''))}</div>${lifeLong ? `<div class="cult-life-more">${lifeExpanded ? '点击收起' : '点击展开全文'}</div>` : ''}</div>`
      : '';

    contentEl.innerHTML = `
      <div class="cult-stage">
        <div class="cult-stage-emoji ${emojiCls}">🧘</div>
        <div class="cult-stage-bubble">${bubble}</div>
        ${levelBar}
      </div>
      <div class="cult-idcard">
        <span class="cult-idcard-item">${root.icon} ${root.label}·${apt.label}</span>
        <span class="cult-idcard-item">🚀 修行速度 ${speedPct}</span>
        <span class="cult-idcard-item">🔥 连续活跃 ${state.streak || 0} 天</span>
        ${(state.reincarnations || 0) > 0 ? `<span class="cult-idcard-item">♻️ 第 ${state.reincarnations + 1} 世</span>` : ''}
      </div>
      <div class="cult-stats">
        ${this._cultStatRow('道心', state.mind)}
        ${this._cultStatRow('心魔', state.demon, true)}
      </div>
      ${state.background && state.background.perk ? `<div class="cult-bg-note">家世：${escapeHtml(state.background.text)}（${CultivationManager.BACKGROUND_PERK_LABELS[state.background.perk]}）</div>` : ''}
      ${lifeHtml}
      ${btHtml}
      ${burst ? '<div class="cult-burst-banner">🔥 <b>心魔爆发中</b> — 修行收益减半！连续 2 天全达标或服🪷清心丹（坊市有售）化解</div>' : ''}
      ${exploreHtml}
      <div class="cult-section-title">🌈 机缘与洞府见闻</div>
      ${fortuneHtml}
      <div class="cult-section-title">🎒 储物袋（点丹药使用）</div>
      ${invHtml}
      <div class="cult-section-title">🏪 坊市（余额 💎 ${state.stones}）</div>
      <div class="cult-shop-grid">${this._cultItemGrid(CultivationManager.SHOP, inv, 'shop')}</div>
      <div class="cult-section-title">📖 修行日志</div>
      ${logHtml}`;
  }

  // 修仙面板事件委托（内容区动态重绘，按钮统一在此分发）
  async _onCultContentClick(e) {
    // 生平卡点击展开/收起全文（v3.30.0；v3.30.2：翻转实例标志后整体重渲染，重渲染不丢展开态）
    if (e.target.closest('#cultLifeCard')) {
      if ((this._lifeDocFull || '').length > 500) {
        this._cultLifeExpanded = !this._cultLifeExpanded;
        await this._renderCultPanel();
      }
      return;
    }
    const rootBtn = e.target.closest('[data-cult-root]');
    if (rootBtn) {
      this._cultSetupRoot = rootBtn.dataset.cultRoot;
      await this._renderCultPanel();
      return;
    }
    if (e.target.closest('#cultSetupConfirm')) {
      const nameInput = document.getElementById('cultNameInput');
      try {
        const { state, created } = await this.cultManager.startJourney(this._cultSetupRoot || 'water', nameInput ? nameInput.value : '');
        if (created) {
          this.showToast('☯ 仙途开启', `${state.daoName} 得${CultivationManager.rootDef(state.root).label}，资质${CultivationManager.aptitudeDef(state.aptitude).label}`, 'success');
          await this._renderCultPanel();
        }
      } catch (err) {
        this.showToast('踏入仙途失败', err.message, 'error');
      }
      return;
    }
    if (e.target.closest('#cultExploreBtn')) {
      await this._doCultivateExplore(false);
      return;
    }
    if (e.target.closest('#cultBreakthroughBtn')) {
      const r = await this.cultManager.attemptBreakthrough();
      if (r.success) {
        const omen = await this._generateTribulationOmen(r.realm.name);
        this.showToast('🌩️ 渡劫成功', `晋级${r.realm.name}境！${omen || '天地异象，紫气东来'}`, 'success');
        this.notificationManager.schedule({
          title: `🌩️ 渡劫成功·${r.realm.name}境`,
          message: omen || `天劫淬体，功成境跃，晋级${r.realm.name}境。`,
          delayMinutes: 0,
          type: 'custom'
        }).catch(() => {});
      } else if (r.died) {
        this.showToast('☠️ 身死道消', '天雷灭体…一缕真灵遁入轮回', 'error');
        this.notificationManager.schedule({
          title: '☠️ 身死道消',
          message: '渡劫失败，天雷灭体。打开修仙面板转世重修——灵根资质将世世继承。',
          delayMinutes: 0,
          type: 'custom'
        }).catch(() => {});
      } else if (r.reason) {
        this.showToast('⚡ 未能渡劫', r.message, 'info');
        if (r.reason !== 'not_full' && r.reason !== 'no_pill') {
          this.notificationManager.schedule({
            title: '💥 渡劫失败',
            message: r.message || '重伤三日，收益减半，修为跌落。养好伤再冲击。',
            delayMinutes: 0,
            type: 'custom'
          }).catch(() => {});
        }
      }
      await this._renderCultPanel();
      return;
    }
    if (e.target.closest('#cultReincarnateBtn')) {
      const st = await this.cultManager.getState();
      // 携前世概要安排今生家世（因果相续）
      let prevSummary = '';
      try {
        const prevDoc = await this.cultManager.getLifeDoc();
        if (prevDoc && prevDoc.text) prevSummary = prevDoc.text.replace(/\s+/g, ' ').slice(-260);
      } catch (_) { /* 前世文档缺失不阻塞 */ }
      const bg = await this._generateBackground(st ? st.reincarnations : 0, prevSummary);
      const r = await this.cultManager.reincarnate(bg);
      if (r.success) {
        this.showToast('♻️ 转世重修', `第 ${r.state.reincarnations} 世开启：${r.state.background.text.slice(0, 30)}…`, 'success');
        await this._renderCultPanel();
      } else {
        this.showToast('无法转世', r.message, 'info');
      }
      return;
    }
    const useBtn = e.target.closest('[data-cult-inv]');
    if (useBtn) {
      const r = await this.cultManager.useItem(useBtn.dataset.cultInv);
      this.showToast(r.success ? '✅ 服用了' : '没用上', r.message, r.success ? 'success' : 'info');
      return;
    }
    const buyBtn = e.target.closest('[data-cult-shop]');
    if (buyBtn) {
      const r = await this.cultManager.buy(buyBtn.dataset.cultShop);
      this.showToast(r.success ? '🏪 购得' : '没买成', r.message, r.success ? 'success' : 'info');
      return;
    }
  }

  // 显示通知横幅
  _showNotificationBanner(notif) {
    const container = document.getElementById('notifBannerContainer');

    const icons = {
      water: 'bell', meal: 'bowl', exercise: 'runner', weight: 'scale',
      sleep: 'moon', report: 'chart', custom: 'bell'
    };
    const type = Object.hasOwn(icons, notif.type) ? notif.type : 'custom';

    const banner = document.createElement('div');
    banner.className = `notif-banner type-${type}`;
    banner.innerHTML = `
      <div class="notif-icon"><svg class="ico" aria-hidden="true"><use href="#icon-${icons[type]}"/></svg></div>
      <div class="notif-body">
        <div class="notif-title">${escapeHtml(notif.title)}</div>
        <div class="notif-message">${escapeHtml(notif.message)}</div>
        <div class="notif-meta">${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</div>
      </div>
      <button class="notif-close" type="button" title="关闭提醒" aria-label="关闭提醒"><svg class="ico" aria-hidden="true"><use href="#icon-close"/></svg></button>
    `;

    // 关闭按钮
    banner.querySelector('.notif-close').addEventListener('click', () => {
      banner.classList.add('notif-out');
      setTimeout(() => banner.remove(), 300);
    });

    if (notif.reminderKey === 'morning') {
      const view = document.createElement('button');
      view.className = 'btn';
      view.type = 'button';
      view.textContent = '查看今日建议';
      view.addEventListener('click', () => {
        banner.remove();
        this._openDailyAdvice();
      });
      banner.querySelector('.notif-body').appendChild(view);
    }

    container.appendChild(banner);

    // 8 秒后自动关闭
    setTimeout(() => {
      if (banner.parentNode) {
        banner.classList.add('notif-out');
        setTimeout(() => banner.remove(), 300);
      }
    }, 8000);
  }

  // 追问放在聊天气泡中，作答后保留问题与答案，供用户回看。
  _showAskUser(turn, question, options, allowCustom, follow) {
    const card = document.createElement('form');
    card.className = 'ask-user-card';
    card.setAttribute('aria-label', '轻伴的追问');
    card.innerHTML = `
      <p class="ask-user-wait" role="status">等待你的回答</p>
      <div class="ask-user-header">
        <p class="ask-user-title"></p>
        <button type="button" class="ask-user-skip">跳过</button>
      </div>
      <div class="ask-user-options"></div>`;
    card.querySelector('.ask-user-title').textContent = question;
    const skip = card.querySelector('.ask-user-skip');
    const choices = card.querySelector('.ask-user-options');
    let input;
    if (allowCustom) {
      const custom = document.createElement('div');
      custom.className = 'ask-user-custom';
      custom.innerHTML = '<input type="text" class="ask-user-input" aria-label="自定义回答" placeholder="或输入回答" required>'
        + '<button type="submit" class="btn accent ask-user-submit">发送</button>';
      card.appendChild(custom);
      input = custom.querySelector('input');
    }

    return new Promise(resolve => {
      let answered = false;
      const finish = value => {
        if (answered) return;
        answered = true;
        card.querySelector('.ask-user-wait').remove();
        skip.remove();
        choices.remove();
        input?.parentElement.remove();
        const reply = document.createElement('div');
        reply.className = 'ask-user-reply';
        reply.textContent = value ? '已回答：' + value : '已跳过';
        card.appendChild(reply);
        resolve(value || '（用户跳过了此问题）');
      };
      skip.addEventListener('click', () => finish(null));
      for (const option of Array.isArray(options) ? options : []) {
        if (typeof option !== 'string' || !option.trim()) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ask-user-option';
        button.textContent = option;
        button.addEventListener('click', () => finish(option));
        choices.appendChild(button);
      }

      let composing = false;
      input?.addEventListener('compositionstart', () => { composing = true; });
      input?.addEventListener('compositionend', () => { composing = false; });
      input?.addEventListener('keydown', event => {
        if (event.key === 'Enter' && (composing || event.isComposing || event.keyCode === 229)) event.preventDefault();
      });
      card.addEventListener('submit', event => {
        event.preventDefault();
        const value = input?.value.trim();
        if (!composing && value) finish(value);
      });
      turn.classList.add('has-ask-user');
      turn.appendChild(card);
      if (follow) {
        const container = document.getElementById('chatMessages');
        const viewport = container.getBoundingClientRect();
        const questionBox = card.getBoundingClientRect();
        // 能显示完整卡片就显示，卡片较高时先保留问题标题及上一段回复。
        const keepAbove = Math.min(88, viewport.height / 4);
        const offset = Math.min(questionBox.bottom - viewport.bottom, questionBox.top - viewport.top - keepAbove);
        if (offset > 0) container.scrollTop += offset;
      }
    });
  }

  // 更新 Token 用量条
  updateTokenBar() {
    const u = this.chatManager.getTokenUsageInfo();
    const ctx = this.chatManager.getContextInfo();
    const maxCtx = window.QINGBAN_SETTINGS?.maxContextTokens || window.QINGBAN_CONFIG?.maxContextTokens || 12000;
    const pct = Math.min(100, Math.round(ctx.estimatedTokens / maxCtx * 100));
    const barColor = pct < 60 ? 'var(--accent)' : pct < 85 ? '#e8a838' : '#e85c5c';

    const fmt = (n) => {
      if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
      return String(n);
    };

    // 折叠状态：一行简要（含模型名）
    const modelName = this._currentModel || '—';
    document.getElementById('tokenBarStats').textContent =
      `[${modelName}] 上下文 ~${fmt(ctx.estimatedTokens)} · 今日 ${fmt(u.todayTotal)} · 累计 ${fmt(u.totalTokens)} · ≈¥${u.cost}`;

    // 展开状态：详细
    document.getElementById('tokenBarDetail').innerHTML = `
      <div class="token-detail-row">
        <div class="token-detail-col">
          <h4>本次对话</h4>
          <div class="token-detail-item"><span>当前模型</span><span class="val highlight">${modelName}</span></div>
          <div class="token-detail-item"><span>上下文大小</span><span class="val">~${fmt(ctx.estimatedTokens)}</span></div>
          <div class="token-detail-item"><span>消息数</span><span class="val">${ctx.messageCount}</span></div>
          <div class="token-progress"><div class="token-progress-fill" style="width:${pct}%;background:${barColor};"></div></div>
          <div class="token-detail-item" style="margin-top:2px;"><span>占用窗口</span><span class="val">${pct}%</span></div>
        </div>
        <div class="token-detail-col">
          <h4>今日花费</h4>
          <div class="token-detail-item"><span>输入</span><span class="val">${fmt(u.todayInput)}</span></div>
          <div class="token-detail-item"><span>输出</span><span class="val">${fmt(u.todayOutput)}</span></div>
          <div class="token-detail-item"><span>合计</span><span class="val highlight">${fmt(u.todayTotal)}</span></div>
          <div class="token-detail-item"><span>API 调用</span><span class="val">${u.todayCalls} 次</span></div>
        </div>
        <div class="token-detail-col">
          <h4>累计花费</h4>
          <div class="token-detail-item"><span>总 Token</span><span class="val highlight">${fmt(u.totalTokens)}</span></div>
          <div class="token-detail-item"><span>总调用</span><span class="val">${u.totalCalls} 次</span></div>
          <div class="token-detail-item"><span>使用天数</span><span class="val">${u.days} 天</span></div>
          <div class="token-detail-item"><span>估算费用</span><span class="val">≈¥${u.cost}</span></div>
        </div>
      </div>
    `;
  }

  // ===== UI 辅助 =====
  _clearProcessingWatchdog() {
    if (this._processingWatchdog === null || this._processingWatchdog === undefined) return;
    clearTimeout(this._processingWatchdog);
    this._processingWatchdog = null;
  }

  setProcessing(processing) {
    this.isProcessing = processing;
    const sendBtn = document.getElementById('sendBtn');
    if (sendBtn) sendBtn.disabled = processing;
    // 不 disable 输入框，保持可编辑（避免 IME 中文输入被阻断）
    const input = document.getElementById('messageInput');
    if (processing) {
      input.setAttribute('data-processing', 'true');
      // 首次模型响应之前保留看门狗，后续流式请求使用适配器的连接与读取超时。
      this._reqStarted = Date.now();
      this._reqStage = 'preparing';
      this._clearProcessingWatchdog();
      const watchdog = setTimeout(() => {
        if (this._processingWatchdog !== watchdog || !this.isProcessing || this._reqStage === 'waiting-user') return;
        this._processingWatchdog = null;
        this.isProcessing = false;
        const sb = document.getElementById('sendBtn'); if (sb) sb.disabled = false;
        input.removeAttribute('data-processing');
        this.hideTyping();
        const waited = this._reqStarted ? Math.round((Date.now() - this._reqStarted) / 1000) : 0;
        const stageTxt = this._reqStage === 'waiting-server'
          ? '服务端长时间未返回（图片识别/生成慢，或连接静默挂起）'
          : '请求在发送前卡住（本地记忆加载 / 前端逻辑）';
        this.addMessage('assistant', `⚠️ 请求等待约 ${waited}s 仍无响应，已自动恢复。诊断：${stageTxt}。可点击「🔄 重试」或重新发送。`);
        this._appendRetryButton(null);
        input.focus();
      }, 180000);
      this._processingWatchdog = watchdog;
      // 实时请求状态条：显示「卡在哪一步、等了多久」，方便排查
      this._showReqStatus();
      if (this._reqTimer) clearInterval(this._reqTimer);
      this._reqTimer = setInterval(() => this._showReqStatus(), 1000);
    } else {
      this._clearProcessingWatchdog();
      this._reqStage = null;
      if (this._reqTimer) { clearInterval(this._reqTimer); this._reqTimer = null; }
      input.removeAttribute('data-processing');
      input.focus();
    }
  }

  // 在当前聊天轮次显示识别和生成状态
  _showReqStatus() {
    if (!this.isProcessing || this._reqStage === 'waiting-user') return;
    // 监听「请求已真正发出」事件，区分「前端准备」与「等服务端返回」两个阶段
    if (!window.__qbStageBound) {
      window.__qbStageBound = true;
      window.addEventListener('qb-llm-stage', (e) => {
        if (this.isProcessing && this._reqStage !== 'waiting-user' && e.detail?.stage === 'sent') {
          this._reqStage = 'waiting-server';
          this._showReqStatus();
        }
      });
    }
    const stages = { recognizing: '正在识别照片', 'waiting-server': '正在生成回复' };
    const label = stages[this._reqStage] || '准备回复';
    const wait = document.querySelector('#typingIndicator .typing-wait');
    if (wait && wait.textContent !== label) wait.textContent = label;
  }

  // 显示进度遮罩
  showProgress(title, status = '') {
    document.getElementById('taskProgressTitle').textContent = title;
    document.getElementById('taskProgressStatus').textContent = status;
    document.getElementById('taskProgressOverlay').style.display = 'flex';
  }

  // 更新进度状态文字
  updateProgress(status) {
    document.getElementById('taskProgressStatus').textContent = status;
  }

  // 隐藏进度遮罩
  hideProgress() {
    document.getElementById('taskProgressOverlay').style.display = 'none';
  }

  // ===== 数据备份面板 =====

  async _openBackupPanel() {
    document.getElementById('backupOverlay').style.display = 'flex';
    await this._renderSnapshotList();
  }

  async _renderSnapshotList() {
    const listEl = document.getElementById('backupSnapshotList');
    try {
      const snaps = await this.backupManager.listSnapshots();
      if (snaps.length === 0) {
        listEl.innerHTML = '<div class="backup-snapshot-empty">暂无快照（跨天时自动生成，也可点击上方按钮立即快照）</div>';
        return;
      }
      listEl.innerHTML = snaps.map((s) => `
        <div class="backup-snapshot-row">
          <span class="backup-snapshot-time">🗂️ ${s.stamp.replace('_', ' ')} · ${s.files.length} 个文件</span>
          <button class="btn backup-restore-btn" data-stamp="${s.stamp}">回滚</button>
        </div>`).join('');
    } catch (e) {
      listEl.innerHTML = '<div class="backup-snapshot-empty">快照列表读取失败: ' + e.message + '</div>';
    }
  }

  async _exportBackup() {
    const btn = document.getElementById('backupExportBtn');
    btn.disabled = true;
    btn.textContent = '正在导出...';
    try {
      const r = await this.backupManager.exportBackup();
      if (r.method === 'filesystem') {
        this.showToast('备份已导出', r.path || r.fileName, 'success');
      } else {
        this.showToast('备份已开始下载', r.fileName, 'success');
      }
    } catch (e) {
      this.showToast('导出失败', e.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '📤 导出全部数据（.qb.json）';
    }
  }

  async _importBackupFile(input) {
    const file = input.files && input.files[0];
    input.value = ''; // 清空以便重复选择同一文件
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const err = this.backupManager.validateBackup(data);
      if (err) {
        this.showToast('导入失败', err, 'error');
        return;
      }
      const fileCount = Object.keys(data.files).length;
      if (!confirm(`导入备份？\n\n文件数: ${fileCount}\n导出时间: ${(data.exportedAt || '未知').replace('T', ' ').slice(0, 16)}\n\n将完整还原为备份时点的数据，当前全部数据会被覆盖！`)) {
        return;
      }
      const r = await this.backupManager.importBackup(data, 'replace');
      this.showToast('备份已导入', `已写入 ${r.written} 个文件，即将刷新...`, 'success');
      // replace 导入后内存中的对话历史与磁盘已不一致，必须整页重载恢复一致状态
      setTimeout(() => location.reload(), 1500);
    } catch (e) {
      this.showToast('导入失败', e.message, 'error');
    }
  }

  async _snapshotNow() {
    try {
      const r = await this.backupManager.snapshotMemory();
      await this._renderSnapshotList();
      this.showToast('快照完成', `${r.saved.length} 个记忆文件 → ${r.stamp}`, 'success');
    } catch (e) {
      this.showToast('快照失败', e.message, 'error');
    }
  }

  _onSnapshotListClick(e) {
    const btn = e.target.closest('.backup-restore-btn');
    if (!btn) return;
    const stamp = btn.dataset.stamp;
    if (!confirm(`确定回滚到快照 ${stamp.replace('_', ' ')} 吗？\n\n将用该快照覆盖 PROFILE.md、BODY_METRICS.md、rules/ 等记忆文件。`)) {
      return;
    }
    this._restoreSnapshot(stamp);
  }

  async _restoreSnapshot(stamp) {
    try {
      const r = await this.backupManager.restoreSnapshot(stamp);
      // 记忆文件变化 → 失效 KV 前缀缓存，刷新文件树
      this.llmService._fixedFiles.forEach((p) => this.llmService._invalidatePrefixCache(p));
      await this.renderFileTree();
      this.showToast('快照已回滚', `已恢复 ${r.restored} 个记忆文件`, 'success');
    } catch (e) {
      this.showToast('回滚失败', e.message, 'error');
    }
  }

  // ===== 健康动态、详细趋势与 AI 周报 =====

  _bindHealthPage() {
    const page = document.getElementById('healthPage');
    document.getElementById('trendBtn').addEventListener('click', () => this._openHealthPage());
    document.getElementById('closeTrend').addEventListener('click', () => this._closeHealthPage());
    document.getElementById('healthFeedTab').addEventListener('click', () => this._selectHealthView('feed'));
    document.getElementById('healthTrendTab').addEventListener('click', () => this._selectHealthView('trend'));
    document.getElementById('trendWeeklyBtn').addEventListener('click', () => this._onWeeklyReportClick());
    document.getElementById('trendBodyRecord').addEventListener('change', () => this._renderBodyReadings());
    const plan = document.getElementById('healthCaloriePlan');
    const form = document.getElementById('healthCaloriePlanForm');
    for (const [key, activity] of Object.entries(CALORIE_ACTIVITY)) form.elements.activity.add(new Option(activity.label, key));
    form.addEventListener('input', () => { form.dataset.editing = 'true'; });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const status = document.getElementById('healthCaloriePlanStatus');
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      try {
        await saveCaloriePlan(this.fm, { enabled: form.elements.enabled.checked,
          activity: form.elements.activity.value, deficit: form.elements.deficit.value ? form.elements.deficit.valueAsNumber : null });
        const today = this.chatManager.getEffectiveToday();
        const state = await saveNutritionGoalSnapshot(this.fm, today);
        delete form.dataset.editing;
        this._renderCaloriePlan(today, state.goals, state.history, state.plan);
        status.textContent = '已保存';
      } catch (error) { status.textContent = error.message; }
      finally { submit.disabled = false; }
    });
    document.getElementById('chatMessages').addEventListener('click', event => {
      if (!event.target.closest('[data-open-calorie-plan]')) return;
      this._openHealthPage('trend');
      plan.open = true;
      plan.querySelector('summary').focus({ preventScroll: true });
    });
    document.getElementById('healthDietHistory').addEventListener('toggle', event => {
      if (event.target.open && this._healthDietHistory?.length) this._renderHealthDietHistory();
    });
    document.getElementById('removeHealthContext').addEventListener('click', () => {
      this._clearHealthContext();
      document.getElementById('messageInput').focus();
    });
    window.addEventListener('popstate', ({ state }) => {
      if (state?.qingbanHealth) this._showHealthPage(state.qingbanHealth);
      else this._hideHealthPage();
    });
    this.fm.onFilesChanged = paths => {
      if (paths.includes(LEARNED_HABITS_PATH)) this.llmService.invalidateResponseCache();
      if (paths.some(path => [BODY_METRICS_KEY, BODY_HISTORY_KEY, CALORIE_PLAN_PATH, 'PROFILE.md', '.meta/metrics-manual.json'].includes(path))) this._saveHealthGoals();
      if (paths.some(path => [NUTRITION_GOAL_HISTORY_PATH, BODY_HISTORY_KEY, DIET_FIBER_PATH].includes(path))) {
        this._scheduleHealthRefresh();
      }
      if (paths.some(path => /^(?:diet\/\d{4}-\d{2}-\d{2}\.md|rules\/food-types\.md|BODY_METRICS\.md|\.meta\/(?:metrics-manual|exercise-records|habit-checkins)\.json)$/.test(path))) {
        this._scheduleHealthRefresh();
      }
    };
    this._saveHealthGoals();
    page.addEventListener('click', event => {
      if (selectChartReading(event)) return;
      const action = event.target.closest('[data-health-action]');
      if (!action) return;
      const type = action.dataset.healthAction;
      if (type === 'more') this._appendHealthTimeline();
      if (type === 'retry') this._refreshHealthPage();
      if (type === 'ask') {
        const card = this._healthCards?.find(item => item.id === action.closest('[data-health-id]')?.dataset.healthId);
        if (card) this._askFromHealth(card);
      }
      if (type === 'training') {
        this._closeHealthPage(false);
        this.showExercisePanel();
      }
      if (type === 'weight' || type === 'diet') {
        this._closeHealthPage(false);
        const input = document.getElementById('messageInput');
        if (!input.value.trim()) input.value = type === 'weight' ? '今天体重 ' : '今天吃了 ';
        this.autoResize(input);
        input.focus();
      }
    });
    page.addEventListener('keydown', event => {
      if (event.key === 'Escape') return this._closeHealthPage();
      if (selectChartReading(event)) return;
      if (event.target.getAttribute('role') !== 'tab' || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' || (event.key !== 'End' && this._healthView !== 'feed') ? 'feed' : 'trend';
      this._selectHealthView(next);
      document.getElementById(next === 'feed' ? 'healthFeedTab' : 'healthTrendTab').focus();
    });
  }

  _openHealthPage(view = 'feed') {
    if (window.history.state?.qingbanHealth) return this._showHealthPage(view);
    window.history.pushState({ ...window.history.state, qingbanHealth: view }, '');
    this._showHealthPage(view);
  }

  _saveHealthGoals() {
    const today = this.chatManager.getEffectiveToday();
    saveNutritionGoalSnapshot(this.fm, today).catch(err => console.warn('[健康] 目标历史保存失败', err));
  }

  _showHealthPage(view) {
    const page = document.getElementById('healthPage');
    if (page.hidden) {
      this._healthVisibleCount = 10;
      document.getElementById('healthDietHistory').open = false;
      page.hidden = false;
      document.querySelector('.app').inert = true;
      document.getElementById('healthPageTitle').focus({ preventScroll: true });
    }
    this._selectHealthView(view);
  }

  _selectHealthView(view) {
    this._healthView = view;
    window.history.replaceState({ ...window.history.state, qingbanHealth: view }, '');
    const feed = view === 'feed';
    for (const [id, active] of [['healthFeedTab', feed], ['healthTrendTab', !feed]]) {
      const tab = document.getElementById(id);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    document.getElementById('healthFeedPanel').hidden = !feed;
    document.getElementById('healthTrendPanel').hidden = feed;
    document.getElementById('healthPageScroll').scrollTop = 0;
    this._refreshHealthPage({ openReport: view === 'weekly' });
  }

  _hideHealthPage(restoreFocus = true) {
    const page = document.getElementById('healthPage');
    if (page.hidden) return;
    page.hidden = true;
    document.querySelector('.app').inert = false;
    if (restoreFocus) document.getElementById('trendBtn').focus({ preventScroll: true });
  }

  _closeHealthPage(restoreFocus = true) {
    this._hideHealthPage(restoreFocus);
    if (window.history.state?.qingbanHealth) window.history.back();
  }

  _scheduleHealthRefresh() {
    if (document.getElementById('healthPage').hidden) return;
    clearTimeout(this._healthRefreshTimer);
    this._healthRefreshTimer = setTimeout(() => this._refreshHealthPage(), 100);
  }

  async _refreshHealthPage({ openReport = false } = {}) {
    const page = document.getElementById('healthPage');
    if (page.hidden) return;
    const view = this._healthView;
    const generation = this._healthGeneration = (this._healthGeneration ?? 0) + 1;
    const current = () => !page.hidden && generation === this._healthGeneration;
    const today = this.chatManager.getEffectiveToday();
    this._healthToday = today;
    const status = document.getElementById('healthFeedStatus');
    if (view === 'feed' && !this._healthCards?.length) status.textContent = '加载记录…';
    if (view !== 'feed' && !document.getElementById('trendWeightBox').hasChildNodes()) {
      document.getElementById('trendWeightBox').textContent = '加载记录…';
    }
    try {
      const data = await loadHealthData(this.statsManager, this.exerciseManager, this.fm, today, { includeDietInsight: view === 'feed' });
      if (!current()) return;
      if (view === 'feed') this._renderHealthFeed(data);
      else await this._renderTrend(data, current);
      if (openReport && current()) {
        await this._loadLatestHealthReport(current);
        if (current()) {
          const report = document.getElementById('healthWeeklySection');
          report.scrollIntoView({ block: 'start' });
          report.focus({ preventScroll: true });
        }
      }
    } catch (error) {
      console.warn('[健康] 加载失败:', error.message);
      if (!current()) return;
      const box = view === 'feed' ? status : document.getElementById('trendWeightBox');
      box.innerHTML = '<div>记录读取失败 <button class="btn" type="button" data-health-action="retry">重试</button></div>';
    }
  }

  _renderHealthFeed(data) {
    const cards = buildHealthFeed(data);
    const latestDiet = cards.find(card => card.kind === 'diet' && card.date < data.today);
    const feed = cards.filter(card => card.kind !== 'diet' || card === latestDiet);
    this._healthDietHistory = cards.filter(card => card.kind === 'diet' && card !== latestDiet);
    const featured = [];
    for (const card of feed) {
      if (featured.length >= 2) break;
      if (!featured.some(item => item.category === card.category)) featured.push(card);
    }
    this._healthCards = cards;
    this._healthTimeline = feed.filter(card => !featured.includes(card));
    const expanded = new Set([...document.querySelectorAll('#healthFeedPanel details[open]')]
      .map(detail => detail.closest('[data-health-id]')?.dataset.healthId));
    document.getElementById('healthHighlights').hidden = featured.length === 0;
    document.getElementById('healthTimeline').hidden = this._healthTimeline.length === 0;
    document.getElementById('healthHighlightCards').innerHTML = featured.map(card => renderHealthCard(card, data.today)).join('');
    const timeline = document.getElementById('healthTimelineCards');
    timeline.innerHTML = this._healthTimeline.slice(0, this._healthVisibleCount).map(card => renderHealthCard(card, data.today)).join('');
    document.getElementById('healthMore').hidden = this._healthVisibleCount >= this._healthTimeline.length;
    document.getElementById('healthFeedStatus').innerHTML = renderHealthStatus(cards, data.errors);
    const history = document.getElementById('healthDietHistory');
    history.hidden = this._healthDietHistory.length === 0;
    document.getElementById('healthDietHistoryCount').textContent = `${this._healthDietHistory.length} 天有记录`;
    if (history.open && !history.hidden) this._renderHealthDietHistory();
    else document.getElementById('healthDietHistoryCards').replaceChildren();
    for (const item of document.querySelectorAll('#healthFeedPanel [data-health-id]')) {
      if (expanded.has(item.dataset.healthId)) item.querySelector('details').open = true;
    }
  }

  _renderHealthDietHistory() {
    const container = document.getElementById('healthDietHistoryCards');
    if (!this._healthDietHistory?.length) return;
    container.innerHTML = this._healthDietHistory.map(card => renderHealthCard(card, this._healthToday)).join('');
  }

  _appendHealthTimeline() {
    const start = this._healthVisibleCount;
    this._healthVisibleCount += 10;
    const timeline = this._healthTimeline.slice(start, this._healthVisibleCount);
    const container = document.getElementById('healthTimelineCards');
    container.insertAdjacentHTML('beforeend', timeline.map(card => renderHealthCard(card, this._healthToday)).join(''));
    document.getElementById('healthMore').hidden = this._healthVisibleCount >= this._healthTimeline.length;
    const heading = container.children[start]?.querySelector('h3');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }

  _askFromHealth(card) {
    this._closeHealthPage(false);
    this._pendingHealthRef = healthReference(card);
    const input = document.getElementById('messageInput');
    const draft = input.value.trimEnd();
    const previous = this._healthDraftQuestion;
    const base = previous && (draft === previous || draft.endsWith('\n\n' + previous))
      ? draft.slice(0, -previous.length).trimEnd() : draft;
    input.value = [base, card.question].filter(Boolean).join('\n\n');
    this._healthDraftQuestion = card.question;
    document.getElementById('healthContextLabel').textContent = `来自健康动态 · ${card.kind === 'body' ? '体成分' : HEALTH_CATEGORIES[card.category]} · ${card.date.slice(5)}`;
    document.getElementById('healthContextChip').hidden = false;
    this.autoResize(input);
    input.focus();
  }

  _clearHealthContext() {
    this._pendingHealthRef = null;
    this._healthDraftQuestion = null;
    document.getElementById('healthContextChip').hidden = true;
  }

  async _loadLatestHealthReport(current) {
    const box = document.getElementById('trendWeeklyBox');
    try {
      const files = await this.fm.listFiles();
      const path = files.map(file => file.path).filter(path => /^weekly\/\d{4}-\d{2}-\d{2}\.md$/.test(path)).sort().at(-1);
      const report = path && await this.fm.readFile(path);
      if (report && current()) {
        box.textContent = report;
        box.style.display = 'block';
      }
    } catch (error) {
      if (current()) {
        box.textContent = '周报暂时无法读取，可以重新生成。';
        box.style.display = 'block';
      }
    }
  }

  async _renderTrend(data, current) {
    const { today, weights, calories, exercises, errors, goals, goalHistory, caloriePlan, bodyMeasurements } = data;
    this._renderCaloriePlan(today, goals, goalHistory, caloriePlan);
    this._renderBodyReadings(bodyMeasurements);
    const retry = '<div class="trend-empty">记录读取失败 <button class="btn" type="button" data-health-action="retry">重试</button></div>';
    const end = weights.filter(row => row.date <= today && row.date >= StatsManager._shiftDate(today, -29)).at(-1);
    const weight = StatsManager.buildWeightSvg(weights, { today, interactive: true });
    document.getElementById('trendWeightBox').innerHTML = errors.weight ? retry : end
      ? chartWithReadout(weight, `${end.date} · ${end.weight} 公斤`) : weight;
    const interactiveChart = html => chartWithReadout(html, '点选日期查看读数');
    document.getElementById('trendCalorieBox').innerHTML = errors.diet ? retry
      : interactiveChart(StatsManager.buildCaloriesSvg(calories, { today, interactive: true }));
    document.getElementById('trendMacroBox').innerHTML = errors.diet ? retry
      : interactiveChart(StatsManager.buildMacroSvg(calories, { today, interactive: true }));
    const exerciseDays = Array.from({ length: 7 }, (_, index) => {
      const date = StatsManager._shiftDate(today, index - 6);
      const day = ExerciseManager.summarize(exercises.filter(record => record.date === date));
      return { date, count: day.count, min: day.totalMin, kcal: day.totalKcal, km: day.totalKm, estimatedCount: day.estimatedCount };
    });
    document.getElementById('trendExerciseBox').innerHTML = errors.training ? retry
      : interactiveChart(StatsManager.buildExerciseSvg(exerciseDays, { today, interactive: true }));
    try {
      const raw = await this.fm.readFile('.meta/habit-checkins.json');
      const counts = StatsManager.aggregateCheckinCounts(raw ? JSON.parse(raw) : []);
      if (current()) document.getElementById('trendHabitBox').innerHTML = chartWithReadout(
        StatsManager.buildHabitHeatmap(counts, { today, interactive: true }), `${today} · ${counts[today] || 0} 次打卡`);
    } catch (_) {
      if (current()) document.getElementById('trendHabitBox').innerHTML = retry;
    }
  }

  _renderBodyReadings(records) {
    const select = document.getElementById('trendBodyRecord');
    const output = document.getElementById('trendBodyReadings');
    if (records) {
      const selected = select.value;
      this._bodyTrendRecords = [...records].sort((a, b) => b.date.localeCompare(a.date) || (b.measuredAt || '').localeCompare(a.measuredAt || ''));
      select.replaceChildren(...this._bodyTrendRecords.map(row => {
        const time = row.measuredAt ? new Date(row.measuredAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
        const weight = bodyMetricValue(row, 'weightKg');
        return new Option([row.date, time, weight === null ? '' : `${weight} kg`].filter(Boolean).join(' · '), row.id);
      }));
      if (this._bodyTrendRecords.some(row => row.id === selected)) select.value = selected;
      document.getElementById('trendBodyPicker').hidden = !this._bodyTrendRecords.length;
    }
    const row = this._bodyTrendRecords?.find(item => item.id === select.value);
    output.replaceChildren();
    if (!row) {
      output.className = 'trend-empty';
      output.textContent = '暂无身体指标记录';
      return;
    }
    output.className = '';
    const groups = new Map();
    for (const reading of bodyReadingRows(row)) {
      const key = reading.source + '/' + reading.sourceLabel;
      if (!groups.has(key)) groups.set(key, { label: reading.sourceLabel, rows: [] });
      groups.get(key).rows.push(reading);
    }
    output.innerHTML = [...groups.values()].map(group => `<section class="health-body-readings">
      <h3>${escapeHtml(group.label)}</h3><dl>${group.rows.map(({ label, displayed }) =>
        `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(displayed)}</dd></div>`).join('')}</dl></section>`).join('');
  }

  _renderCaloriePlan(today, goals, history, plan) {
    const form = document.getElementById('healthCaloriePlanForm');
    if (!form.dataset.editing) {
      form.elements.enabled.checked = plan.enabled === true;
      form.elements.activity.value = plan.activity ?? '';
      form.elements.deficit.value = plan.deficit ?? '';
    }
    const target = goals.total;
    const details = document.getElementById('healthCaloriePlanBasis');
    const basis = target ? calorieBasisLines(calorieBasisForDate(today, history)) : [];
    details.replaceChildren(...basis.map(line => {
      const item = document.createElement('li');
      item.textContent = line;
      return item;
    }));
    details.hidden = !basis.length;
    const amount = target && (target.min === target.max ? target.min : `${target.min}–${target.max}`);
    document.getElementById('healthCaloriePlanCurrent').textContent = target
      ? `${basis.length ? '当前估算目标' : '档案中的目标'} ${amount} 千卡/天`
      : plan.enabled ? '需要可用的成人档案、目标体重和近期称重。可以在聊天里告诉轻伴你的目标体重。' : '未设热量目标';
  }

  // 生成 AI 周报（endDate 为周期最后一天），写入 weekly/<endDate>.md
  async _generateWeeklyReport(endDate) {
    const today = this.chatManager.getEffectiveToday();
    const [{ weights, calories }, { goals, history }] = await Promise.all([
      this.statsManager.getDailyStats(), loadNutritionGoalState(this.fm, today)
    ]);
    const startDate = StatsManager._shiftDate(endDate, -6);

    // 近 7 天习惯完成情况（直接读原始 JSON，格式与 habit-manager 一致）
    let habitSummary = '';
    try {
      const habits = JSON.parse((await this.fm.readFile('.meta/habits.json')) || '[]').filter((h) => h.active !== false);
      const checkins = JSON.parse((await this.fm.readFile('.meta/habit-checkins.json')) || '[]');
      const lines = habits.map((h) => {
        const cs = checkins.filter((c) => c.habitId === h.id && c.date >= startDate && c.date <= endDate);
        const daysHit = new Set(cs.map((c) => c.date)).size;
        const total = cs.reduce((s, c) => s + (c.amount || 1), 0);
        return `- ${h.name}: 打卡 ${daysHit}/7 天，累计 ${Math.round(total * 10) / 10}${h.unit || ''}`;
      });
      habitSummary = lines.join('\n');
    } catch (e) {
      console.warn('[周报] 习惯数据读取失败:', e.message);
    }

    // 近 7 天「营养观察」行汇总（diet 文件中 AI 按食物组记录的微量元素缺口，供补剂建议参考）
    let macroNotes = '';
    try {
      const files = await this.fm.listFiles();
      const notes = [];
      for (const f of files) {
        const m = f.path.match(/^diet\/(\d{4}-\d{2}-\d{2})\.md$/);
        if (!m || m[1] < startDate || m[1] > endDate) continue;
        const md = await this.fm.readFile(f.path);
        const obs = md.match(/-\s*营养观察[：:]\s*(.+)/);
        if (obs) notes.push(`${m[1]}：${obs[1].trim()}`);
      }
      macroNotes = notes.join('\n');
    } catch (e) {
      console.warn('[周报] 营养观察汇总失败:', e.message);
    }

    // 近 7 天运动明细（v3.22.0 运动板块）
    let exerciseText = '';
    try {
      const exerciseRecords = await this.exerciseManager.getRecentRecords(7, endDate);
      const exerciseWeek = await this.exerciseManager.getWeekSummary(7, endDate);
      exerciseText = ExerciseManager.buildWeeklySummaryText(exerciseWeek, exerciseRecords);
    } catch (e) {
      console.warn('[周报] 运动汇总失败:', e.message);
    }

    // 宠物本周动态（v3.25.0）
    let petText = '';
    try {
      petText = PetManager.buildWeeklyDigestText(await this.petManager.getWeeklyDigest(startDate, endDate));
    } catch (e) {
      console.warn('[周报] 宠物汇总失败:', e.message);
    }

    const dataSection = StatsManager.buildWeeklyDataSection(weights, calories, habitSummary, endDate, macroNotes, exerciseText, petText);
    const bodyText = await bodyAnalysisContext(this.fm, startDate, endDate);
    const prompt = `你是轻伴的周报助手。请基于以下真实数据生成本周（${startDate} ~ ${endDate}）减重周报，350-500 字。

${dataSection}
${bodyText ? '\n## 身体指标记录\n' + bodyText : ''}

## 当日热量目标与记录
${weeklyCalorieTargets(calories.filter(row => row.date >= startDate && row.date <= endDate), today, goals, history)}

## 要求
1. 数据必须原值引用，不得编造数据中不存在的信息。热量评价按各日生效目标及记录覆盖，只对有据可查的日期比较，不把漏记当成实际摄入不足。体重可按统一单位比较。其他身体指标仅依据标明可比的读数计算变化，保留来源和原单位
2. 结构：热量摄入解读 → 营养素与补剂 → 运动情况（有记录时结合时长/距离/消耗点评，无记录不展开）→ 体重变化 → 习惯完成情况 → 下周 1-3 条具体可执行的建议
3. 「营养素与补剂」段：解读三大营养素日均与蛋白质是否达标（减脂期建议 1.2~1.6g/kg 体重）；结合「营养观察」指出微量元素缺口（如钙/omega-3/维C/B族/铁）；补剂建议**食物优先**，仅对持续出现的缺口用"可以考虑XX补剂"的措辞，注明个体差异、遵医嘱，不做诊断、不推荐剂量
4. 语气温暖、不评判；数据缺失的维度如实说明"本周未记录"，不要臆测`;

    const result = await (this._settlementRun ? this._settlementLlm : this.llm).chat([{ role: 'user', content: prompt }], null, { currentDate: this.chatManager._getToday() });
    const content = (result && result.content) || '【周报生成失败，请重试】';
    const path = `weekly/${endDate}.md`;
    await this.fm.writeFile(path, content);
    return { path, content };
  }

  // 周报生成成功（v3.21.0 激励系统）：应用内横幅 + 预约下一个周一 08:30 系统推送
  // 周一 fresh-start 效应打开率最高；原生轨走 schedule.at（App 被杀仍可达），Web 轨尽力而为
  async _notifyWeeklyReportReady(report) {
    try {
      if (!this._headlessSettlement) this._showNotificationBanner({ title: '📊 本周周报已生成', message: report.path, type: 'report' });
      const now = new Date();
      const target = new Date(now);
      target.setHours(8, 30, 0, 0);
      let daysAhead = (((8 - target.getDay()) % 7) + 7) % 7 || 7; // 下一个周一（周日 → 明天）
      if (daysAhead === 7 && target > now) daysAhead = 0;         // 今天恰是周一且 08:30 未过 → 今天早上
      target.setDate(target.getDate() + daysAhead);
      const delayMinutes = Math.max(1, Math.round((target - now) / 60000));
      await this.notificationManager.schedule({
        title: '📊 上周周报已生成',
        message: '热量、体重、习惯一周全景，点开趋势页看看',
        delayMinutes,
        type: 'report'
      });
    } catch (e) {
      console.warn('[App] 周报推送预约失败:', e.message);
    }
  }

  async _onWeeklyReportClick() {
    const btn = document.getElementById('trendWeeklyBtn');
    const box = document.getElementById('trendWeeklyBox');
    btn.disabled = true;
    btn.textContent = '正在生成本周周报...（约 20-40 秒）';
    box.style.display = 'none';
    try {
      const endDate = this.chatManager.getEffectiveToday();
      const r = await this._generateWeeklyReport(endDate);
      box.textContent = r.content;
      box.style.display = 'block';
      this.showToast('周报已生成', r.path, 'success');
      // 重建索引让文件树/按需加载感知新文件
      try {
        await this.indexManager.rebuildIndex();
        this.onDemandLoader?.invalidateIndexCache();
        await this.renderFileTree();
      } catch (_) { /* 索引刷新失败不影响周报展示 */ }
    } catch (e) {
      this.showToast('周报生成失败', e.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '生成本周周报';
    }
  }

  // 显示 Toast 通知（3 秒后自动消失）
  showToast(title, msg = '', type = 'success') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;

    const icons = { success: '✓', error: '✕', info: 'ℹ' };
    const icon = icons[type] || icons.info;

    toast.innerHTML = `
      <div class="toast-icon">${icon}</div>
      <div class="toast-body">
        <div class="toast-title">${title}</div>
        ${msg ? `<div class="toast-msg">${msg}</div>` : ''}
      </div>
    `;

    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('toast-out');
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }

  autoResize(textarea) {
    textarea.style.height = 'auto';
    textarea.style.height = Math.min(textarea.scrollHeight, 100) + 'px';
  }

  formatMarkdown(text, { mealCards = false } = {}) {
    if (!text) return '';
    const blocks = [];
    const blockMarker = rendered => `\uE000${blocks.push(rendered) - 1}\uE001`;

    // 代码块（```...```）
    let html = String(text).replace(/```(\w*)\n?([\s\S]*?)```/g, (m, lang, code) => {
      return blockMarker(`<pre class="md-codeblock"><code>${this.escapeHtml(code.trim())}</code></pre>`);
    });

    // 表格独立渲染，流式回复完成后再汇总餐食数据。
    html = html.replace(CHAT_TABLE, table => {
      const rendered = renderChatTable(table, { mealCards });
      return rendered ? blockMarker(rendered) : table;
    });
    html = this.escapeHtml(html);

    // 标题（###, ##, #）
    html = html.replace(/^###\s+(.+)$/gm, '<h3 class="md-h3">$1</h3>');
    html = html.replace(/^##\s+(.+)$/gm, '<h2 class="md-h2">$1</h2>');
    html = html.replace(/^#\s+(.+)$/gm, '<h1 class="md-h1">$1</h1>');

    // 分割线（--- 或 ***）
    html = html.replace(/^(?:---|\*\*\*)$/gm, '<hr class="md-hr">');

    // 引用块（> ...）
    html = html.replace(/^&gt;\s?(.+)$/gm, '<blockquote class="md-quote">$1</blockquote>');

    // 无序列表（- 或 * 开头）
    html = html.replace(/(?:^|\n)((?:[-*]\s+.+(?:\n|$))+)/g, (m, list) => {
      const items = list.trim().split('\n').map(line => 
        line.replace(/^[-*]\s+/, '').trim()
      );
      return '\n<ul class="md-ul">' + items.map(i => `<li>${i}</li>`).join('') + '</ul>\n';
    });

    // 有序列表（1. 2. 3.）
    html = html.replace(/(?:^|\n)((?:\d+\.\s+.+(?:\n|$))+)/g, (m, list) => {
      const items = list.trim().split('\n').map(line => 
        line.replace(/^\d+\.\s+/, '').trim()
      );
      return '\n<ol class="md-ol">' + items.map(i => `<li>${i}</li>`).join('') + '</ol>\n';
    });

    // 粗体
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    // 斜体
    html = html.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '<em>$1</em>');
    // 行内代码
    html = html.replace(/`(.+?)`/g, '<code class="md-code">$1</code>');
    // 链接 [text](url)
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener" class="md-link">$1</a>');

    // 动作卡片 [[exercise:动作id]]（v3.31.0，放在所有行内规则之后，卡片内容不再受 markdown 规则影响）
    // id 段宽松匹配：AI 编造/中文 id 查库失败时 _renderExerciseCard 返回空串，不留语法残留
    html = html.replace(/\[\[exercise:([^\]]+)\]\]/g, (m, id) => this._renderExerciseCard(id.trim()));

    // 换行（连续两个换行 = 段落分隔，单个换行 = <br>）
    html = html.replace(/\n\n/g, '</p><p>');
    html = '<p>' + html + '</p>';
    // 修复：不要在块级元素外面包 <p>
    html = html.replace(/<p>(<(?:h[123]|ul|ol|pre|table|blockquote|hr|div)[\s\S]*?<\/(?:h[123]|ul|ol|pre|table|blockquote|hr|div)>)<\/p>/g, '$1');
    html = html.replace(/<p>\n*<\/p>/g, '');
    // 单个换行转 <br>（在 <p> 内）
    html = html.replace(/\n/g, '<br>');
    html = html.replace(/(?:<br>)*\uE000(\d+)\uE001(?:<br>)*/g, (marker, index) =>
      blocks[index] ? `</p>${blocks[index]}<p>` : marker);
    html = html.replace(/<p><\/p>/g, '');

    return html;
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text || '';
    return div.innerHTML;
  }

  // 动作卡片（v3.31.0）— [[exercise:动作id]] 语法渲染：动画演示 + 器械/肌肉/难度标签 + 英文原文步骤
  // 未知 id（AI 编造）返回空串，不渲染任何内容
  _renderExerciseCard(id) {
    const m = ExerciseLibrary.toCardModel(id);
    if (!m) return '';
    const tags = [m.equipmentZh, ...m.musclesZh, m.levelZh, m.categoryZh]
      .filter(Boolean)
      .map(t => `<span class="ex-tag">${this.escapeHtml(t)}</span>`)
      .join('');
    const steps = m.instructions.map(s => `<li>${this.escapeHtml(s)}</li>`).join('');
    return `<div class="ex-card">`
      + `<div class="ex-card-head"><span class="ex-card-title">${this.escapeHtml(m.name)}</span><span class="ex-card-tags">${tags}</span></div>`
      + `<div class="ex-card-anim">`
      + `<img class="ex-f1" src="${m.frames[0]}" alt="动作演示" loading="lazy" decoding="async" onerror="this.parentNode.style.display='none'">`
      + `<img class="ex-f2" src="${m.frames[1]}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">`
      + `</div>`
      + `<details class="ex-card-steps"><summary>分步要领（英文原文，中文讲解见对话）</summary><ol>${steps}</ol></details>`
      + `</div>`;
  }

  formatArgs(args) {
    if (!args) return '';
    if (args.path) return `path: ${args.path}`;
    if (args.pattern) return `pattern: ${args.pattern}`;
    if (args.path && args.content) return `path: ${args.path}, ${args.content.length} chars`;
    return JSON.stringify(args).substring(0, 80);
  }

  getToolIcon(tool) {
    const icons = {
      read_file: '<svg class="ico ico-sm"><use href="#icon-read"/></svg>',
      write_file: '<svg class="ico ico-sm"><use href="#icon-write"/></svg>',
      search_files: '<svg class="ico ico-sm"><use href="#icon-search"/></svg>',
      append_file: '<svg class="ico ico-sm"><use href="#icon-append"/></svg>'
    };
    return icons[tool] || '<svg class="ico ico-sm"><use href="#icon-warn"/></svg>';
  }
}

// 启动应用
if (document.getElementById('fileTree')) {
  const app = new App();
  app.init().catch(err => {
    console.error('App init failed:', err);
    document.getElementById('fileTree').innerHTML = '<div style="padding:20px;color:var(--warn);font-size:12px;">初始化失败: ' + err.message + '</div>';
  });
}
