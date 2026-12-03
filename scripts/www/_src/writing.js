/* 写译范文模板（原样取自重构前版本，仅把编辑区改成 data-essay-area、去掉发音按钮）。
   这是「每个单元范文卡」的固定文案，属于界面内容而非词库数据。 */
function writingTplDefault(u) {
  return `
      <div class="practice-header" style="display:flex; align-items:center; padding:10px 12px; cursor:pointer;">
        <label class="practice-check" onclick="event.stopPropagation()">
          <input type="checkbox" ${practiceDone[u.id] ? 'checked' : ''} onchange="togglePractice('${u.id}', this.checked)">
          已完成
        </label>
        <div style="flex:1; display:flex; justify-content:space-between; align-items:center; font-size:13px; font-weight:600; color:#6b3fa0;" onclick="this.closest('.writing-section').classList.toggle('open')">
          <span>✍️ 本Lesson写译汉译英练习（强制运用当日单词）</span>
          <span class="arrow">▼</span>
        </div>
      </div>
      <div class="writing-content">
        <div class="cn-prompt">
          许多年轻人都怀揣远大抱负，想要成为所在领域杰出、知名的人物，但只有少数人能将这个目标变为现实。杰出的成功者并不一定比普通人更有天赋，这并非例外。让他们脱颖而出的，是积极进取的前行动力，以及战胜自我怀疑和一次次挫折的勇气。<br><br>
          例如，许多出色、不凡的职场人并不会把日常工作看成一件平凡的琐事。他们学着与队友协作配合，而不会将辅助性的次要工作视作毫无价值。这种堪称模范的习惯会随着时间带来巨大的成长，哪怕在最初阶段，旁人很少会对他们的努力给出正面评价。
        </div>
        <div class="answer-block">
          <button class="answer-toggle" onclick="event.stopPropagation(); this.closest('.answer-block').classList.toggle('open')">
            <span>📝 查看英文参考范文（写完再点）</span>
            <span class="arrow">▼</span>
          </button>
          <div class="answer-content">
            <div class="editable-tip">可直接在下方编辑，给生词加中文注释、标记重点，保存后本地永久留存</div>
            <div class="editable-essay" data-essay-area="${u.id}" contenteditable="true">
              ${editedEssays[u.id] ? editedEssays[u.id] : `
              <p>Many young people hold the <span class="highlight-word">ambition</span> to become <span class="highlight-word">eminent</span> and <span class="highlight-word">prominent</span> figures in their fields, but only a few <span class="bonus-tag">写作加分</span>turn this goal into reality. It is not an <span class="highlight-word">exception</span> that <span class="highlight-word">outstanding</span> achievers are not necessarily more talented than ordinary people. What makes them <span class="score-tag">翻译踩分</span>stand out is their <span class="highlight-word">aggressive</span> <span class="bonus-tag">写作加分</span>drive to move forward, and the courage to <span class="highlight-word">conquer</span> <span class="score-tag">翻译踩分</span>self-doubt and repeated setbacks.</p>
              <p><span class="score-tag">通用踩分</span>For <span class="highlight-word">instance</span>, many <span class="highlight-word">brilliant</span> and <span class="highlight-word">remarkable</span> professionals do not see <span class="score-tag">翻译踩分</span>routine work as a <span class="highlight-word">commonplace</span> task. They learn to <span class="highlight-word">coordinate</span> <span class="bonus-tag">写作加分</span>with teammates instead of treating <span class="highlight-word">subordinate</span> work as worthless. Such <span class="highlight-word">exemplary</span> habits bring <span class="highlight-word">tremendous</span> progress <span class="bonus-tag">写作加分</span>over time, even if others rarely make positive <span class="highlight-word">comments</span> on their efforts in the early stage.</p>
              `}
            </div>
            <button class="save-essay-btn" onclick="event.stopPropagation(); saveEditedEssay('${u.id}')">💾 保存编辑内容</button>
          </div>
        </div>
        <div class="answer-block">
          <button class="answer-toggle" onclick="event.stopPropagation(); this.closest('.answer-block').classList.toggle('open')">
            <span>💡 查看可复用万能句型</span>
            <span class="arrow">▼</span>
          </button>
          <div class="answer-content">
            <ol class="sentence-list">
              <li>Many young people hold the ambition to ..., but only a few turn this goal into reality.（现象引入类开头通用）</li>
              <li>It is not an exception that ...（替代烂大街的It is well known that，引出普遍规律）</li>
              <li>Such exemplary habits bring tremendous progress over time.（举例论证段万能收尾句）</li>
            </ol>
          </div>
        </div>
        <div class="answer-block">
          <button class="answer-toggle" onclick="event.stopPropagation(); this.closest('.answer-block').classList.toggle('open')">
            <span>📝 我的练习批改结果</span>
            <span class="arrow">▼</span>
          </button>
          <div class="answer-content">
            <p style="margin-bottom:8px;"><b>一、拼写/词义混淆（写译直接扣分点）</b></p>
            <ul style="padding-left:18px; font-size:12.5px; margin-bottom:12px; line-height:1.8;">
              <li>youngers → young people：young是形容词，无表“人”的名词复数，你后半句的表达正确，属于笔误</li>
              <li>emnient → eminent：当日核心词，字母顺序笔误，意为“杰出的”</li>
              <li>yields → fields：yield意为“产量、产出”，表达“领域”用field</li>
              <li>actitive/congress → aggressive：congress意为“国会”属于单词记混，“积极进取的”为aggressive</li>
              <li>self deny → self-doubt：deny是动词“否认”，“自我怀疑”是固定名词搭配</li>
              <li>comeback → setbacks：comeback意为“复出、东山再起”，“挫折”用setback</li>
              <li>examplary → exemplary：当日核心词，拼写漏字母，意为“模范的”</li>
              <li>growthes → growth：“成长”为不可数名词，无复数形式</li>
              <li>remark → comments：表“评价”，此处用复数comments更贴合语境</li>
            </ul>

            <p style="margin-bottom:8px;"><b>二、语法/搭配错误（基础提分点）</b></p>
            <ul style="padding-left:18px; font-size:12.5px; margin-bottom:12px; line-height:1.8;">
              <li>冠词错误：元音音素开头的单词前用an，正确为an exception、an aggressive</li>
              <li>主谓一致：主语为复数时be动词用are，正确为brilliant achievers are；“成功者”用achiever比successor（继承者）准确</li>
              <li>固定搭配：“实现目标”为make it come true/turn...into reality；可数名词用few修饰，less仅修饰不可数名词；“把…看作”固定搭配为see/treat...as，think不能直接和as连用</li>
              <li>时态逻辑：客观规律用一般现在时，不用将来时won't、过去式gave；表“即使”用even if，whether仅表“是否”</li>
              <li>冗余问题：形容词直接作表语即可，无需加the emnient、worthless things这类冗余名词结构</li>
            </ul>

            <p style="margin-bottom:8px;"><b>修正版（保留你的表达习惯，不硬套范文）：</b></p>
            <p style="font-size:12.5px; background:#f8f7fc; padding:8px; border-radius:6px;">
              Many young people have grand ambitions and want to become eminent in their fields, but only a few people can make it come true. It is not an exception that brilliant achievers are not necessarily more talented than ordinary people. What makes them outstanding is an aggressive drive to move forward, and the courage to conquer self-doubt and repeated setbacks.<br><br>
              For instance, many prominent professionals do not see routine work as a commonplace. They learn to coordinate with teammates, and do not treat subordinate work as worthless. Such exemplary habits will bring them tremendous growth, even if others rarely give positive comments on their efforts in the early stage.
            </p>
          </div>
        </div>
      </div>
    `;
}

function writingTpl1124(u) {
  return `
      <div class="practice-header" style="display:flex; align-items:center; padding:10px 12px; cursor:pointer;">
        <label class="practice-check" onclick="event.stopPropagation()">
          <input type="checkbox" ${practiceDone[u.id] ? 'checked' : ''} onchange="togglePractice('${u.id}', this.checked)">
          已完成
        </label>
        <div style="flex:1; display:flex; justify-content:space-between; align-items:center; font-size:13px; font-weight:600; color:#6b3fa0;" onclick="this.closest('.writing-section').classList.toggle('open')">
          <span>✍️ 本Lesson写译汉译英练习（强制运用当日单词）</span>
          <span class="arrow">▼</span>
        </div>
      </div>
      <div class="writing-content">
        <div class="cn-prompt">
          随着数字技术的普及，人工智能相关产品的更新速度早已超越大众预期，相关领域的创业热度在近三年急剧攀升。早在行业爆发之前，就有观察者预判，这股热潮会快速消退，最终留下过剩的产能，甚至在资本退潮后引发行业衰退。<br><br>
          但实际发展证明，行业从业者并未让局面走向退化。他们继承了前任技术迭代留下的经验，没有回避产品本身内在的缺陷，逐步建立了稳定的开发规范，让普通用户也能便捷获取相关技术服务。行业发展不会永远保持上升，当增速逐步回落、问题开始浮出水面时，只有主动调整而非等到局面彻底恶化才被迫让步，才能让技术发展超越短期的利益波动，真正创造长期价值。
        </div>
        <div class="answer-block">
          <button class="answer-toggle" onclick="event.stopPropagation(); this.closest('.answer-block').classList.toggle('open')">
            <span>📝 查看英文参考范文（写完再点）</span>
            <span class="arrow">▼</span>
          </button>
          <div class="answer-content">
            <div class="editable-tip">可直接在下方编辑，给生词加中文注释、标记重点，保存后本地永久留存</div>
            <div class="editable-essay" data-essay-area="${u.id}" contenteditable="true">
              <p>With the spread of digital technology, the updating speed of AI products has long <span class="highlight-word">surpassed</span> public expectations, and entrepreneurial passion in related fields has <span class="highlight-word">surged</span> sharply over the past three years. Long before the industry <span class="highlight-word">ascended</span> into boom, observers predicted that this trend would quickly <span class="highlight-word">recede</span>, leaving <span class="highlight-word">surplus</span> production capacity and even triggering an industrial <span class="highlight-word">recession</span> after capital withdrew.</p>
              <p>But reality proved that practitioners did not let the situation <span class="highlight-word">degenerate</span>. They <span class="highlight-word">inherited</span> experience from <span class="highlight-word">predecessors</span> in technical iteration, faced <span class="highlight-word">inherent</span> defects of products, and gradually established <span class="highlight-word">stable</span> development rules, allowing ordinary users to gain easy <span class="highlight-word">access</span> to related technical services. An industry will never keep ascending forever. When growth rate <span class="highlight-word">descends</span> and problems begin to <span class="highlight-word">surface</span>, only proactive adjustment, rather than forced <span class="highlight-word">concession</span> after the situation <span class="highlight-word">deteriorates</span>, can help technology <span class="highlight-word">transcend</span> short-term profit fluctuations and <span class="highlight-word">generate</span> long-term value.</p>
            </div>
            <button class="save-essay-btn" onclick="event.stopPropagation(); saveEditedEssay('${u.id}')">💾 保存编辑内容</button>
          </div>
        </div>
        <div class="answer-block">
          <button class="answer-toggle" onclick="event.stopPropagation(); this.closest('.answer-block').classList.toggle('open')">
            <span>💡 查看可复用万能句型</span>
            <span class="arrow">▼</span>
          </button>
          <div class="answer-content">
            <ol class="sentence-list">
              <li>... has long surpassed public expectations, and ... has surged sharply over the past ... years.（现象类开头通用，描述发展趋势）</li>
              <li>Long before ... ascended into boom, observers predicted that ... would quickly recede.（引出预判/反向观点通用）</li>
              <li>Only proactive adjustment, rather than forced concession after the situation deteriorates, can ... transcend short-term fluctuations and generate long-term value.（结尾总结观点通用）</li>
            </ol>
          </div>
        </div>
      </div>
      `;
}

function writingTpl1130(u) {
  return `
      <div class="practice-header" style="display:flex; align-items:center; padding:10px 12px; cursor:pointer;">
        <label class="practice-check" onclick="event.stopPropagation()">
          <input type="checkbox" ${practiceDone[u.id] ? 'checked' : ''} onchange="togglePractice('${u.id}', this.checked)">
          已完成
        </label>
        <div style="flex:1; display:flex; justify-content:space-between; align-items:center; font-size:13px; font-weight:600; color:#6b3fa0;" onclick="this.closest('.writing-section').classList.toggle('open')">
          <span>✍️ 本Lesson写译练习（汉译英+六级标准范文，可直接誊写）</span>
          <span class="arrow">▼</span>
        </div>
      </div>
      <div class="writing-content">
        <div class="cn-prompt">
          当突发风险和意外灾难出现时，很多人第一反应是陷入恐慌，被负面情绪支配，甚至做出不理智的选择。但从过往的经验来看，盲目的恐慌不仅无法解决问题，还会成为我们应对困难的阻碍，让原本可控的小问题演变成难以挽回的灾难。<br><br>
          真正理性的应对方式，从来不是等到风险降临才临时补救。在日常就保持必要的警惕，提前做好预防措施，才能有效威慑潜在的风险，在问题产生时从容应对。我们既要学会克服心理层面的障碍，也要重视每一个影响结果的核心要素。合理的预防机制并不意味着对风险的过度胆怯，反而能给我们带来更有保障的回报，帮助我们在风险来临时打破阻碍，提升应对问题的能力。
        </div>
        <div class="answer-block">
          <button class="answer-toggle" onclick="event.stopPropagation(); this.closest('.answer-block').classList.toggle('open')">
            <span>📝 查看六级标准范文（写完再对照，可直接誊写练手感）</span>
            <span class="arrow">▼</span>
          </button>
          <div class="answer-content">
            <div class="editable-tip">范文符合六级写作评分标准，可直接编辑加注释，本地自动保存</div>
            <div class="editable-essay" data-essay-area="${u.id}" contenteditable="true">
              <p>When unexpected risks and sudden <span class="highlight-word">catastrophes</span> arise, many people fall into <span class="highlight-word">panic</span> at the first reaction, dominated by negative emotions and even making irrational choices. However, past experience shows that blind panic can never solve problems. It will instead become a <span class="highlight-word">barrier</span> to handling difficulties, and <span class="highlight-word">block</span> us from taking proper action, turning a controllable minor issue into an irreversible disaster.</p>
              <p>A rational response never relies on last-minute remedies after risks arrive. Staying <span class="highlight-word">alert</span> in daily life and taking <span class="highlight-word">precautions</span> in advance can effectively <span class="highlight-word">deter</span> potential risks and help us stay calm when problems emerge. We need to overcome <span class="highlight-word">psychological</span> barriers, and attach importance to every core <span class="highlight-word">factor</span> that shapes the final result. Proper precaution does not mean excessive fear of risks. It brings us guaranteed <span class="highlight-word">rewards</span>, breaks through obstacles and <span class="highlight-word">elevates</span> our ability to handle emergencies.</p>
            </div>
            <button class="save-essay-btn" onclick="event.stopPropagation(); saveEditedEssay('${u.id}')">💾 保存编辑内容</button>
          </div>
        </div>
        <div class="answer-block">
          <button class="answer-toggle" onclick="event.stopPropagation(); this.closest('.answer-block').classList.toggle('open')">
            <span>💡 可复用万能高分句型</span>
            <span class="arrow">▼</span>
          </button>
          <div class="answer-content">
            <ol class="sentence-list">
              <li>When ... arise, many people fall into panic at the first reaction, dominated by negative emotions.（社会现象类开头通用，描述大众第一反应）</li>
              <li>... can never solve problems. It will instead become a barrier to ..., turning ... into ...（反向论证危害，替代简单的it is bad）</li>
              <li>... does not mean excessive fear. It brings us guaranteed rewards, ... elevates our ability to ...（结尾总结观点，正向升华主题）</li>
            </ol>
          </div>
        </div>
      </div>
      `;
}

function writingTplPractice(u, practiceHtml) {
  return `
      <div class="practice-header" style="display:flex; align-items:center; padding:10px 12px; cursor:pointer;">
        <label class="practice-check" onclick="event.stopPropagation()">
          <input type="checkbox" ${practiceDone[u.id] ? 'checked' : ''} onchange="togglePractice('${u.id}', this.checked)">
          已完成
        </label>
        <div style="flex:1; display:flex; justify-content:space-between; align-items:center; font-size:13px; font-weight:600; color:#6b3fa0;" onclick="this.closest('.writing-section').classList.toggle('open')">
          <span>✍️ 本Lesson写译汉译英练习</span>
          <span class="arrow">▼</span>
        </div>
      </div>
      <div class="writing-content">
        ${practiceHtml}
      </div>
      `;
}
