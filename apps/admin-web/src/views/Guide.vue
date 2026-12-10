<template>
  <div class="guide-page">
    <div class="page-head">
      <div>
        <h2>使用引导</h2>
        <p class="desc">
          给管理员看的后台说明书：每个菜单做什么、怎么用、有哪些红线。
          品牌统一客服；门店只是收衣点；不保存平台密码；AI 不能退款、不能改订单。
        </p>
      </div>
    </div>

    <section class="page-card toc">
      <h3 class="section-title">目录</h3>
      <div class="toc-grid">
        <a href="#hard-rules">硬性规则</a>
        <a href="#first-run">首次上线顺序</a>
        <a href="#recv">接待</a>
        <a href="#org">组织与边端</a>
        <a href="#ai">AI 与知识</a>
        <a href="#ops">运营与系统</a>
        <a href="#faq">常见问题</a>
      </div>
    </section>

    <section id="hard-rules" class="page-card">
      <h3 class="section-title">硬性规则（务必遵守）</h3>
      <ul class="bullet">
        <li><strong>自动发送默认关。</strong>仅「自动回复」开启平台自动发送时，才对当前受众范围内的 AI 会话建发送任务并由边端点发送。白名单与全部客户规则相同；白名单时仍只处理名单内顾客。</li>
        <li><strong>白名单外</strong>：不入库、不回复、不转人工。</li>
        <li><strong>不填平台密码</strong>到本系统；不调用订单写接口；不编造洗衣单、金额、时效、满意度。</li>
        <li><strong>对客文案</strong>禁止出现「美团」「抖音」「点评」等平台名（平台会拦截）；用「线上渠道」「本平台」等说法。</li>
        <li><strong>闲聊 / 结束语</strong>不转人工；业务咨询先查<strong>已发布</strong>知识库，命中才可答；没有依据再转人工。退款/赔偿/改价等红线拦截。</li>
        <li><strong>边端</strong>：同一时间一台电脑一个进程；不停用第二台 Chrome 附着；重启边端不用 <code>taskkill /T</code>。</li>
      </ul>
    </section>

    <section id="first-run" class="page-card">
      <h3 class="section-title">首次上线推荐顺序</h3>
      <ol class="steps">
        <li>
          <strong>平台账号</strong> → 登记美团/抖音 → 本机 Chrome 登录后点<strong>启用</strong>
          <router-link class="goto" to="/accounts">去配置</router-link>
        </li>
        <li>
          <strong>自动回复</strong> → 建议先白名单 + 测试昵称；需要代发再开「平台自动发送」（全部客户规则相同）
          <router-link class="goto" to="/ai-reply">去配置</router-link>
        </li>
        <li>
          <strong>模型配置</strong> → 配文本模型（规划+生成）；按需配向量
          <router-link class="goto" to="/models">去配置</router-link>
        </li>
        <li>
          <strong>知识库</strong> → 导入/编写 → <strong>发布</strong>（草稿不参与回答）
          <router-link class="goto" to="/knowledge">去配置</router-link>
        </li>
        <li>
          <strong>边端</strong> → 下载安装包 → 签发令牌 → 客服机 <code>1-setup.bat</code> → <code>2-start.bat</code>
          <router-link class="goto" to="/edge">去配置</router-link>
        </li>
        <li>
          <strong>值班群机器人</strong> → 企微群添加机器人 → 在「通知 · 值班群」粘贴 Webhook → 发送测试
          <router-link class="goto" to="/notifications">去配置</router-link>
        </li>
        <li>
          <strong>工作台</strong> → 用白名单测试号发消息，核对入库、建议、接管
          <router-link class="goto" to="/workspace">打开工作台</router-link>
        </li>
      </ol>
    </section>

    <section id="recv" class="page-card">
      <h3 class="section-title">接待</h3>

      <article class="mod">
        <header>
          <h4>今日看板</h4>
          <router-link to="/dashboard">打开</router-link>
        </header>
        <p><strong>干什么：</strong>看当天接待量、会话、接管、发送等汇总，方便值班盯盘。</p>
        <p><strong>怎么用：</strong>登录后默认首页；数字来自业务事件汇总，无演示假数。</p>
        <p><strong>注意：</strong>口径以报表字典为准；异常波动先看「监控」「异常」「边端」是否在线。</p>
      </article>

      <article class="mod">
        <header>
          <h4>工作台</h4>
          <router-link to="/workspace">打开</router-link>
        </header>
        <p><strong>干什么：</strong>人工接待主界面：会话列表、消息、认领接管、回复、交还 AI、看 AI 建议与影子评价。</p>
        <p><strong>怎么用：</strong></p>
        <ol class="inner">
          <li>待接管会话点认领后进入「我的」；回复内容经边端在平台页发送，状态先「待发送」再确认。</li>
          <li>可查看 AI 建议；「会采用 / 不采用」只做影子统计，不直接改发送任务。</li>
          <li>处理完可交还 AI，或转给其他客服；交还后原处理人不能再发。</li>
        </ol>
        <p><strong>注意：</strong>人工回复不受「平台自动发送」开关限制，但仍需边端在线才能发出。</p>
      </article>

      <article class="mod">
        <header>
          <h4>接管队列</h4>
          <router-link to="/takeovers">打开</router-link>
        </header>
        <p><strong>干什么：</strong>列出等待人工的任务（规则/知识不足/明确要人工等），便于分配认领。</p>
        <p><strong>怎么用：</strong>优先处理等待久的；认领后到工作台回复。企微通知也会带工作台链接（来自云端 <code>CORS_ORIGIN</code>）。</p>
      </article>

      <article class="mod">
        <header>
          <h4>会话</h4>
          <router-link to="/conversations">打开</router-link>
        </header>
        <p><strong>干什么：</strong>按条件检索历史/进行中会话，查看模式（AI / 待人工 / 人工）与摘要。</p>
        <p><strong>怎么用：</strong>排查某顾客是否入库、是否被白名单跳过、模式是否异常时用。</p>
      </article>

      <article class="mod">
        <header>
          <h4>客户</h4>
          <router-link to="/customers">打开</router-link>
        </header>
        <p><strong>干什么：</strong>品牌侧客户档案：昵称、状态、标签、备注；手机号默认脱敏。</p>
        <p><strong>怎么用：</strong>可备注、打标、拉黑（拉黑后只能人工）。查看完整手机号需权限并写审计。</p>
        <p><strong>注意：</strong>身份来自平台键/昵称，弱身份不要当强身份用。</p>
      </article>

      <article class="mod">
        <header>
          <h4>订单查询</h4>
          <router-link to="/orders">打开</router-link>
        </header>
        <p><strong>干什么：</strong>只读查洗衣单（单号或手机号），结果可落快照备查。</p>
        <p><strong>怎么用：</strong>需运维配置订单只读接口；身份未确认的会话可能拒绝查单。</p>
        <p><strong>注意：</strong>禁止写单、改单、退款；查不到就转人工，不要让模型编进度。</p>
      </article>
    </section>

    <section id="org" class="page-card">
      <h3 class="section-title">组织与边端</h3>

      <article class="mod">
        <header>
          <h4>门店 / 业务人员</h4>
          <span class="links">
            <router-link to="/stores">门店</router-link>
            <router-link to="/staff">业务人员</router-link>
          </span>
        </header>
        <p><strong>干什么：</strong>维护收衣网点与业务员资料，供知识/查询引用；不是门店独立客服系统。</p>
        <p><strong>怎么用：</strong>导入或手工维护名称、地址、电话等；停用而不是物理删除。</p>
      </article>

      <article class="mod">
        <header>
          <h4>平台账号</h4>
          <router-link to="/accounts">打开</router-link>
        </header>
        <p><strong>干什么：</strong>登记本品牌在各平台的客服登录号（美团经营宝、抖音来客等），供边端租约与入库归属。</p>
        <p><strong>怎么用：</strong></p>
        <ol class="inner">
          <li>登记：选平台 → 显示名（本系统好认即可）→ 平台标识（唯一备注，如 <code>meituan-test</code>，不是密码）。</li>
          <li>新号默认<strong>暂停</strong>；本机已登录对应平台后点<strong>启用</strong>。</li>
          <li>暂停某一平台后，边端<strong>不再启动/巡检</strong>该平台（不开页、不读列表、不入库）；另一平台启用则照常。</li>
          <li>风控暂停需「恢复」并写原因；登录失效/页面失效不能硬点恢复。</li>
        </ol>
        <p><strong>注意：</strong>未启用时闸门日志为 <code>meituan=paused</code> / <code>missing</code>；启用且租约正常为 <code>lease_ok</code>。</p>
      </article>

      <article class="mod">
        <header>
          <h4>平台录制</h4>
          <router-link to="/platform-recording">打开</router-link>
        </header>
        <p><strong>干什么：</strong>给<strong>没有内置适配器</strong>的客服页扩展：点选槽位 → 试跑 → 发布选择器包。</p>
        <p><strong>怎么用：</strong>按页内「操作引导」逐步做；美团/抖音走内置适配器，勿在此重复登记。</p>
        <p><strong>注意：</strong>只存 CSS 选择器，不存可执行脚本；用测试号录制。</p>
      </article>

      <article class="mod">
        <header>
          <h4>边端</h4>
          <router-link to="/edge">打开</router-link>
        </header>
        <p><strong>干什么：</strong>管理客服 Windows 上的 RPA 进程：下载安装包、签发注册令牌、看在线/页面状态。</p>
        <p><strong>怎么用：</strong></p>
        <ol class="inner">
          <li>客服机装 Node.js 22+（<code>corepack enable</code>）和 Chrome。</li>
          <li>本页下载安装包并解压；对「本机边端」签发令牌（只显示一次）。</li>
          <li>解压目录 <code>1-setup.bat</code> 填云端地址与令牌；日常 <code>2-start.bat</code>；卡住用 <code>4-restart.bat</code>。</li>
          <li>看闸门日志：<code>meituan=lease_ok|paused|missing</code>、<code>auto_send</code>、白名单是否为空。</li>
        </ol>
        <p><strong>注意：</strong>同时只能一台在线；冷备保持停用；包内不含令牌/密码。</p>
      </article>

      <article class="mod">
        <header>
          <h4>客服 / 用户 / 角色</h4>
          <span class="links">
            <router-link to="/agents">客服</router-link>
            <router-link to="/users">用户</router-link>
            <router-link to="/roles">角色</router-link>
          </span>
        </header>
        <p><strong>干什么：</strong>客服并发与在线；后台登录账号；角色权限（菜单与接口同一套权限点）。</p>
        <p><strong>怎么用：</strong>按职责赋角色；无门店客服角色。改权限后重新登录或刷新会话再生效。</p>
      </article>
    </section>

    <section id="ai" class="page-card">
      <h3 class="section-title">AI 与知识</h3>

      <article class="mod">
        <header>
          <h4>自动回复</h4>
          <router-link to="/ai-reply">打开</router-link>
        </header>
        <p><strong>干什么：</strong>控制谁进 AI、是否允许边端代发。</p>
        <p><strong>怎么用：</strong>建议先「仅白名单」+ 真实列表昵称自测；确认稳定后再切「全部客户」。「平台自动发送」对白名单与全部客户规则相同，仍须开开关。</p>
      </article>

      <article class="mod">
        <header>
          <h4>转人工词</h4>
          <router-link to="/handover-words">打开</router-link>
        </header>
        <p><strong>干什么：</strong>顾客说了这些词就进待接管。</p>
        <p><strong>怎么用：</strong>编辑后必须<strong>发布</strong>；草稿不参与判断。与内置「转人工/找真人」等叠加。</p>
      </article>

      <article class="mod">
        <header>
          <h4>规则</h4>
          <router-link to="/rules">打开</router-link>
        </header>
        <p><strong>干什么：</strong>关键词/状态规则优先于模型（如投诉、红线）。</p>
        <p><strong>怎么用：</strong>改草稿 → 发布；运行时只读已发布。发布前看回归提示，避免误伤闲聊。</p>
      </article>

      <article class="mod">
        <header>
          <h4>商品映射</h4>
          <router-link to="/products">打开</router-link>
        </header>
        <p><strong>干什么：</strong>平台商品与门店等映射，审核后才能参与绑定逻辑。</p>
        <p><strong>怎么用：</strong>可 CSV 导入草稿 → 审核通过。未审核不参与。</p>
      </article>

      <article class="mod">
        <header>
          <h4>知识库</h4>
          <router-link to="/knowledge">打开</router-link>
        </header>
        <p><strong>干什么：</strong>品牌统一问答依据；咨询类命中已发布片段才可答。</p>
        <p><strong>怎么用：</strong></p>
        <ol class="inner">
          <li>TXT/MD/CSV 导入或手工建草稿 → 他人发布（发布权与作者分离更稳妥）。</li>
          <li>发布后切分与向量；可下线。草稿、未发布不参与检索。</li>
        </ol>
        <p><strong>注意：</strong>知识里的金额不能当「可承诺报价」的唯一依据；缺依据转人工，勿让模型瞎编。</p>
      </article>

      <article class="mod">
        <header>
          <h4>Prompt</h4>
          <router-link to="/prompts">打开</router-link>
        </header>
        <p><strong>干什么：</strong>覆盖生成/规划等系统提示的版本管理。</p>
        <p><strong>怎么用：</strong>草稿 → 发布；未发布不生效。改规划提示时仍须遵守 JSON 字段与红线。</p>
      </article>

      <article class="mod">
        <header>
          <h4>AI 运行</h4>
          <router-link to="/ai-runs">打开</router-link>
        </header>
        <p><strong>干什么：</strong>每条建议/转人工的过程：原因、Token、引用片段、门闸结果。</p>
        <p><strong>怎么用：</strong>排查「为何转人工」「为何没发送」时打开对应会话触发消息的运行记录。</p>
      </article>

      <article class="mod">
        <header>
          <h4>模型配置</h4>
          <router-link to="/models">打开</router-link>
        </header>
        <p><strong>干什么：</strong>配置文本/向量等供应商与默认模型；密钥打码入库。</p>
        <p><strong>怎么用：</strong>至少配好生成（及规划，可与生成同模型）。向量用于知识检索。生效来源可能是库内或环境变量。</p>
        <p><strong>注意：</strong>密钥勿写进仓库或发到群里。</p>
      </article>
    </section>

    <section id="ops" class="page-card">
      <h3 class="section-title">运营与系统</h3>

      <article class="mod">
        <header>
          <h4>日报</h4>
          <router-link to="/reports">打开</router-link>
        </header>
        <p><strong>干什么：</strong>按日看接待/咨询等指标，可导出；必要时按日重算（只重放事件）。</p>
        <p><strong>注意：</strong>无事件时显示 0，不造假数。</p>
      </article>

      <article class="mod">
        <header>
          <h4>监控</h4>
          <router-link to="/monitor">打开</router-link>
        </header>
        <p><strong>干什么：</strong>看 API/库/Redis、自动发送闸门、队列与依赖是否正常。</p>
        <p><strong>怎么用：</strong>边端或发送异常时先看这里与「边端」页心跳。</p>
      </article>

      <article class="mod">
        <header>
          <h4>审计</h4>
          <router-link to="/audit">打开</router-link>
        </header>
        <p><strong>干什么：</strong>谁在何时改了配置、签发了令牌、启停了账号等。</p>
      </article>

      <article class="mod">
        <header>
          <h4>通知 · 值班群</h4>
          <router-link to="/notifications">打开</router-link>
        </header>
        <p><strong>干什么：</strong>配置企业微信值班群机器人，并查看已推送的通知记录。</p>
        <p><strong>怎么配：</strong></p>
        <ol class="inner">
          <li>企业微信值班群 → 群设置 → 群机器人 → 添加 → 复制 Webhook。</li>
          <li>本页粘贴完整地址并保存（需 <code>config.write</code>）。页面永不回显全文，只显示末四位。</li>
          <li>点「发送测试」，群内应收到连通测试消息。</li>
          <li>优先用本页品牌配置；清除后回退环境变量 <code>WECOM_WEBHOOK_URL</code>。两者皆空则只记「未发送」。</li>
        </ol>
        <p><strong>注意：</strong>群里回复不会认领会话；认领只在工作台。勿把 Webhook 写入 Git。</p>
      </article>

      <article class="mod">
        <header>
          <h4>异常</h4>
          <router-link to="/incidents">打开</router-link>
        </header>
        <p><strong>干什么：</strong>边端掉线、页面失效、双租约风控等高优先级问题单。</p>
        <p><strong>怎么用：</strong>看详情时间线；处理后人工写原因关闭。心跳恢复后单仍可能保留，需人工确认。</p>
      </article>

      <article class="mod">
        <header>
          <h4>业务配置</h4>
          <router-link to="/configs">打开</router-link>
        </header>
        <p><strong>干什么：</strong>非密钥类业务开关与文案配置。</p>
        <p><strong>注意：</strong>禁止在此存放密钥、企微完整地址、平台密码；值班群到「通知 · 值班群」，模型密钥到「模型配置」。</p>
      </article>
    </section>

    <section id="faq" class="page-card">
      <h3 class="section-title">常见问题</h3>
      <dl class="faq">
        <dt>边端在线但不入库、不点开会话？</dt>
        <dd>看平台账号是否<strong>启用</strong>；自动回复白名单是否为空；边端日志闸门是否 <code>lease_ok</code>。</dd>

        <dt>为什么一句「好的好的你下去吧」会转人工？</dt>
        <dd>旧逻辑可能把较长结束语当咨询。当前应：闲聊/结束语短回不建接管；业务咨询无已发布知识才转人工。仍异常时到「AI 运行」看 reason。</dd>

        <dt>开了自动发送却不发？</dt>
        <dd>必须同时：自动发送开关开、顾客在当前受众范围内、会话为 AI 模式、边端在线且持有租约、账号自动化为 active。</dd>

        <dt>知识写了但不回答？</dt>
        <dd>是否已<strong>发布</strong>；向量模型是否可用；问题是否被当成闲聊。查「AI 运行」引用片段。</dd>

        <dt>工作台能回、平台看不到？</dt>
        <dd>边端是否在线、是否点发送失败（对客文案含平台名会被拦）；看发送任务 ack 与异常单。</dd>

        <dt>转人工了但值班群没消息？</dt>
        <dd>打开「通知 · 值班群」看是否已配置、测试是否成功；通知列表是否为「未发送」。同一会话 300 秒内可能被冷却合并。</dd>
      </dl>
    </section>
  </div>
</template>

<style scoped>
.guide-page {
  max-width: 920px;
}
.toc-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
}
.toc-grid a {
  font-size: 14px;
}
.bullet,
.steps,
.inner {
  margin: 0;
  padding-left: 1.25rem;
  color: #344054;
  line-height: 1.65;
  font-size: 14px;
}
.bullet li,
.steps li {
  margin: 0.55rem 0;
}
.steps .goto {
  margin-left: 8px;
  font-size: 13px;
  white-space: nowrap;
}
.mod {
  padding: 14px 0;
  border-top: 1px solid #eaecf0;
}
.mod:first-of-type {
  border-top: none;
  padding-top: 4px;
}
.mod header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 6px;
}
.mod h4 {
  margin: 0;
  font-size: 15px;
  color: #101828;
}
.mod .links {
  display: flex;
  gap: 12px;
  font-size: 13px;
}
.mod p {
  margin: 0.35rem 0;
  font-size: 13px;
  line-height: 1.6;
  color: #344054;
}
.mod code,
.faq code,
.bullet code,
.steps code {
  font-size: 12px;
  padding: 0 4px;
  background: #f2f4f7;
  border-radius: 4px;
}
.faq dt {
  margin-top: 12px;
  font-weight: 600;
  color: #101828;
  font-size: 14px;
}
.faq dd {
  margin: 4px 0 0;
  color: #475467;
  font-size: 13px;
  line-height: 1.55;
}
</style>
