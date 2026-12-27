// Generate a temporary copy with deterministic interactions. The delivered preview contains no test driver.
import {readFileSync, writeFileSync} from 'node:fs';
const source=readFileSync('dist/VRStick-Quest.html','utf8');
const test = async () => {
  const output=document.createElement('output');
  document.body.prepend(output);
  output.style.display='none';
  try {
    const check=(test,what)=>{if(!test) throw Error(what);};
    const hud=scope.querySelector('.hud > div:not(.loading)').shadowRoot;
    const stage=scope.querySelector('.hud');
    const text=id=>hud.getElementById(id).textContent;
    const label=key=>scope.querySelector('[data-key="'+key+'"] span').textContent;
    const guideA=()=>hud.querySelector('.key-guide [data-key="right-low"]');
    const aux=()=>hud.querySelector('.choices');
    const auxMode=()=>aux().dataset.mode;
    const auxValues=()=>[...aux().querySelectorAll('.sector .value')];
    const entryX=x=>hud.querySelector('.entry').getAttribute('transform').startsWith('translate('+x+' '+(x===400?427:438)+')');
    const highlighted=()=>hud.querySelector('[data-index].current text')?.textContent;
    function pointer(type,clientX,clientY) {
      stage.dispatchEvent(new PointerEvent(type,{clientX,clientY,pointerId:3,button:0,bubbles:true}));
    }
    function tap(clientX,clientY) {
      pointer('pointerdown',clientX,clientY);
      pointer('pointerup',clientX,clientY);
    }
    function tapHud(x,y) {
      const rect=stage.getBoundingClientRect();
      tap(rect.left+rect.width*x/800,rect.top+rect.height*y/716);
    }
    check(entryX(596) && byId('bar').getAttribute('aria-pressed')==='false','default dual wheels');
    check(byId('bar').textContent.trim()==='单轮盘模式' && byId('bar').title.includes('单轮盘模式') &&
      stage.getAttribute('aria-label')==='双轮盘模式','wheel mode labels');
    check(byId('swap').textContent.trim()==='右手打字' && byId('swap').title.includes('右摇杆输入拼音'),'right-hand entry label');
    check(byId('swap').getAttribute('aria-pressed')==='true' &&
      byId('swap-buttons').getAttribute('aria-pressed')==='false','initial swap controls');
    check(auxMode()==='symbols' && auxValues().map(n=>n.textContent).join('')==='，。？！、…~：','idle punctuation');
    check(aux().querySelector('.hub .value').textContent==='空格' &&
      aux().querySelector('.hub .sub').textContent==='符号','symbol wheel center');
    for (const hand of ['left','right']) {
      for (const key of ['trigger','low','high','grip']) {
        const selector='[data-hand="'+hand+'"] [data-key="'+hand+'-'+key+'"]';
        check(hud.querySelector('.key-guide '+selector) && scope.querySelector('.keys '+selector),'hand group '+hand+'/'+key);
      }
    }
    const mode=()=>hud.querySelector('.entry').dataset.mode;
    const field=hud.getElementById('field');
    const editor=hud.getElementById('editor');
    const strip=hud.getElementById('strip');
    const toggleList=byId('show-candidates');
    const forcedList=()=>toggleList.disabled && toggleList.getAttribute('aria-pressed')==='true' &&
      toggleList.title==='单轮盘模式，此设置项无效' && +getComputedStyle(toggleList).opacity===1;
    const listOn=()=>strip.getBoundingClientRect().height>0;
    const showAll=()=>[...strip.querySelectorAll('[data-index] text')].map(t=>t.textContent);
    const caret=hud.getElementById('caret');
    function checkSurfaces(dark) {
      check(getComputedStyle(stage).filter==='none','no glow on whole HUD');
      const fields=[field,strip.querySelector(':scope > .frost')];
      for (const node of hud.querySelectorAll('svg, svg *')) {
        const style=getComputedStyle(node);
        if(fields.includes(node)) {
          check(style.fill.includes('#field-tone') && style.filter.includes('drop-shadow(') &&
            style.stroke!=='none','soft edge on editor and candidate backgrounds');
        } else check(style.filter==='none' && !style.fill.includes('#field-tone'),'unexpected glow on '+node.tagName);
      }
      const panel=dark?'rgb(51, 51, 51)':'rgb(224, 225, 226)';
      const keys=dark?'rgb(96, 96, 96)':'rgb(247, 247, 248)';
      const core=dark?'rgb(61, 61, 61)':'rgb(197, 200, 203)';
      for (const [selector,tone] of [
        ['.key-guide .frost',panel], ['.entry > .frost',keys], ['.choices > .frost',keys],
        ['.entry .core',core], ['.choices .core',core], ['#quick > .frost',dark?'rgb(34, 34, 34)':panel]
      ]) {
        const style = getComputedStyle(hud.querySelector(selector));
        check(style.fill===tone && style.stroke==='none',
          'neutral background without outline '+selector+' dark='+dark);
      }
      check(getComputedStyle(hud.querySelector('.entry .sector .value')).fill===
        (dark?'rgb(246, 246, 246)':'rgb(0, 0, 0)'),'wheel lettering follows theme');
    }
    checkSurfaces(false);
    check(+field.getAttribute('height')===100 && +caret.getAttribute('x')<55,'short field, caret on left');
    check(!editor.textContent.trim() && !editor.querySelector('#mapping,#hint,#mode'),'empty editable line');
    check(!listOn() && toggleList.getAttribute('aria-pressed')==='true','no candidates while idle');
    const top=()=>hud.querySelector('.entry .sector .value');
    const sub=hud.querySelector('.entry .sector .sub');
    const fontPx=node=>parseFloat(getComputedStyle(node).fontSize);
    function size(node, expected, name) {
      for (const item of [node,...node.querySelectorAll('tspan')]) {
        const px=fontPx(item);
        check(px===expected,name+' '+item.textContent+' font-size '+px);
      }
    }
    function regular(node, name) {
      const weight=getComputedStyle(node).fontWeight;
      check(weight==='400',name+' '+node.textContent+' font-weight '+weight);
    }
    const entryLabels=()=>[...hud.querySelectorAll('.entry .sector .value')];
    const t9=['ABC','DEF','MNO','WXYZ','TUV','PQRS','GHI','数字','JKL'];
    const t9Labels=[...entryLabels(),hud.querySelector('.entry .hub .value')];
    check(t9Labels.length===t9.length,'all T9 labels');
    t9Labels.forEach((node,i)=>{
      check(node.textContent===t9[i],'T9 '+i+' '+node.textContent);
      size(node,28,'T9');
    });
    regular(t9Labels[7],'T9 mode key');
    const nextMode=(label,where)=>{
      check(t9Labels[7].textContent===label && t9Labels[7].closest('.sector').querySelector('.sub').textContent==='1',where+' mode key');
      regular(t9Labels[7],where);
      size(t9Labels[7],28,where);
    };
    nextMode('数字','symbols at opening');
    check(top().textContent==='ABC' && sub.textContent==='2' && fontPx(top())>fontPx(sub),'letter-first input');
    const key=(code,type)=>main.dispatchEvent(new KeyboardEvent(type,{bubbles:true,code}));
    const press=code=>{key(code,'keydown');key(code,'keyup');};
    // The real keyboard shortcuts and the hit boxes use the physical controls.
    const openQuick=async code=>{
      key(code,'keydown');
      await new Promise(resolve=>setTimeout(resolve,685));
      key(code,'keyup');
      check(byId('quick-key').getAttribute('aria-expanded')==='true',code+' opens menu');
      const background=hud.getElementById('typing');
      const alpha=+getComputedStyle(background).opacity;
      check(background.getBoundingClientRect().width>0 && alpha>0 && alpha<.45,'keyboard dimmed behind menu');
      const close=hud.getElementById('quick-close');
      check(getComputedStyle(close.querySelector('rect')).fill==='none' &&
        getComputedStyle(close.querySelector('path')).stroke!=='none','bare close icon');
      check(byId('swap').disabled && byId('clear').disabled,'ordinary actions locked');
    };
    const item=i=>hud.querySelector('[data-quick-index="'+i+'"]');
    const on=i=>item(i).classList.contains('on');
    const chosen=i=>item(i).classList.contains('selected');
    const tapRow=(i,x=400)=>tapHud(x,184+70*i);
    function checkMenuFrame(expanded) {
      const frame=hud.querySelector('#quick > .frost').getBoundingClientRect();
      const rect=stage.getBoundingClientRect();
      check(Math.abs(frame.height-(expanded?640:584)*rect.height/716)<.2 &&
        Math.abs(frame.top+frame.height/2-rect.top-rect.height/2)<.2,'centered menu frame');
      const last=item(5).querySelector('.quick-focus').getBoundingClientRect();
      const guide=hud.getElementById('quick-guide').getBoundingClientRect();
      const notice=hud.getElementById('quick-confirm').getBoundingClientRect();
      check(last.bottom<guide.top && guide.bottom<frame.bottom,'sixth row fits above footer');
      check(expanded ? notice.top>last.bottom && notice.bottom<guide.top : !notice.height,
        'confirmation and footer spacing');
    }
    const quickGuide=()=>hud.querySelector('#quick-guide title').textContent;
    const guideToggle=byId('key-guide-toggle');
    press('Digit6');press('Digit4');
    await openQuick('KeyB');
    check(item(4).getAttribute('aria-label')==='单轮盘模式' && !on(4),'fifth quick action defaults to dual wheels');
    check(hud.querySelectorAll('.quick-row').length===6 && item(5).getAttribute('aria-label')==='性能模式' &&
      item(5).querySelector('text').textContent==='性能模式' && !on(5),'performance mode defaults off');
    checkMenuFrame(false);
    check(item(1).querySelector('text').textContent==='自动送出' && item(1).getAttribute('aria-label')==='自动送出','auto-send label');
    check(quickGuide()==='L摇杆  ↑↓      A 确定      B退出' && chosen(0) && on(0),'normal quick start');
    const knob=item(0).querySelector('.switch-knob');
    const onX=knob.getBoundingClientRect().left;
    check(!knob.querySelector('path') && getComputedStyle(knob.querySelector('circle')).fill==='rgb(255, 255, 255)','plain white switch');
    press('KeyA');
    check(knob.getBoundingClientRect().left < onX,'knob slides on toggle');
    check(!on(0),'A toggles input state');
    press('ArrowDown');press('Space');
    check(chosen(1) && !on(1) && hud.getElementById('quick-confirm').style.display!=='none','trigger asks to confirm');
    checkMenuFrame(true);
    press('KeyA');
    check(on(1),'A confirms automatic send in simulation');
    checkMenuFrame(false);
    tapRow(1,388);
    check(!on(1),'click off');
    tapRow(2,477);
    check(chosen(2) && on(2) && hud.querySelector('svg.dark'),'click dark mode');
    check(byId('highlight').value==='#bdd3e4' && byId('highlight-reset').disabled,'default picker follows dark mode');
    check(getComputedStyle(item(2).querySelector('.quick-focus')).fill==='rgb(189, 211, 228)','dark selection sky blue');
    check(document.body.classList.contains('dark') && getComputedStyle(caret).fill==='rgb(246, 246, 246)','preview and caret follow dark mode');
    checkSurfaces(true);
    check(on(3),'key guide defaults on');
    tapRow(3);
    check(chosen(3) && !on(3) && guideToggle.getAttribute('aria-pressed')==='false','guide follows quick setting');
    tapRow(5,615);
    check(chosen(5) && on(5) && item(5).getAttribute('aria-checked')==='true' && !on(4),
      'click performance switch without changing wheel mode');
    press('Digit6');press('Backspace');press('KeyX');
    tapHud(657,112);
    check(+getComputedStyle(hud.getElementById('typing')).opacity===1,'close icon restores keyboard');
    check(!byId('clear').disabled && hud.getElementById('quick').style.display==='none' && text('composition')==='ni','menu does not edit Pinyin');
    check(!guideA().getBoundingClientRect().width,'guide hidden after menu closes');
    await openQuick('KeyB');
    check(on(5) && chosen(0),'performance setting retained on reopen');
    press('ArrowUp');
    check(chosen(5),'up wraps to performance mode');
    press('KeyA');
    check(!on(5) && item(5).getAttribute('aria-checked')==='false','A disables performance mode');
    press('KeyB');
    check(text('composition')==='ni','performance changes preserve composition');
    guideToggle.click();
    check(guideA().getBoundingClientRect().width>0,'external button restores guide');
    press('Space');
    check(text('draft')==='你','editing resumes on close');
    reset.click();byId('swap-buttons').click();
    await openQuick('KeyY');
    check(quickGuide()==='L摇杆  ↑↓      A 确定      Y退出' && on(2) && !on(0),'swapped menu and persisted theme');
    press('KeyA');
    check(on(0),'A stays A');
    press('ArrowUp');
    check(chosen(5) && !on(5),'performance mode remains off after reopening with Y');
    press('ArrowUp');
    check(chosen(4) && !on(4),'up from performance selects single wheel setting');
    press('ArrowUp');
    check(chosen(3) && on(3),'up from single wheel selects guide and external setting persists');
    press('ArrowUp');press('Space');
    check(!on(2) && !hud.querySelector('svg.dark'),'up from guide selects theme');
    check(byId('highlight').value==='#383838','default picker returns to dark gray');
    check(!document.body.classList.contains('dark') && getComputedStyle(caret).fill==='rgb(51, 51, 51)','preview and caret return to light mode');
    checkSurfaces(false);
    press('KeyY');
    check(byId('quick-key').getAttribute('aria-expanded')==='false','single Y closes');
    byId('swap-buttons').click();
    reset.click();
    const visible=node=>{
      const s=getComputedStyle(node);
      return s.display!=='none' && s.visibility==='visible' && +s.opacity>0 && +s.fillOpacity>0 && s.fill!=='none';
    };
    const luminance=node=>{
      const rgb=getComputedStyle(node).fill.match(/[\d.]+/g).slice(0,3).map(v=>v/255);
      const [r,g,b]=rgb.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
      return .2126*r+.7152*g+.0722*b;
    };
    const wedges=[...hud.querySelectorAll('.wheel .sector path.wedge')];
    check(wedges.length===16 && !hud.querySelector('.rim,.arc,.spot'),'only filled sectors');
    for(const side of ['entry','choices']) {
      const wheel=hud.querySelector('.'+side);
      check(wheel.querySelectorAll(':scope > circle').length===1,side+' extra rim');
      const sectors=wheel.querySelectorAll('.sector');
      for(let i=0;i<8;i++) {
        const where=side+' sector '+i;
        const polar=(r,deg=0)=>{
          const a=(45*i+deg)*Math.PI/180;
          return new DOMPoint(r*Math.sin(a),-r*Math.cos(a));
        };
        const {x,y}=polar(133).matrixTransform(wheel.getScreenCTM());
        pointer('pointerdown',x,y);
        const sector=sectors[i], wedge=sector.querySelector('path.wedge');
        check(sector.classList.contains('active') && visible(wedge) && wedges.filter(visible).length===1,where+' active');
        const local=wedge.getScreenCTM().inverse().multiply(wheel.getScreenCTM());
        const inside=(r,deg)=>wedge.isPointInFill(polar(r,deg).matrixTransform(local));
        check(inside(70) && inside(193) && inside(133,-20) && inside(133,20),where+' underfilled');
        check(!inside(55) && !inside(205) && !inside(133,-25) && !inside(133,25),where+' overflow');
        for(const node of sector.querySelectorAll('text')) {
          if(!node.textContent) continue;
          const a=luminance(node), b=luminance(wedge);
          check(visible(node) && (Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=3,where+' poor contrast '+node.textContent);
        }
        pointer('pointerup',x,y);
        check(!wheel.querySelector('.sector.active') && ![...wheel.querySelectorAll('.wedge')].some(visible),where+' release');
        reset.click();
      }
    }
    const picker=byId('highlight');
    const paint=hex=>{
      picker.value=hex;
      picker.dispatchEvent(new Event('input'));
    };
    const ink=node=>getComputedStyle(node).fill;
    const paintOf=node=>{
      const s=getComputedStyle(node);
      return s.fill+' / '+s.fillOpacity;
    };
    const transparent=node=>{
      const s=getComputedStyle(node);
      return s.fill==='none' || +s.fillOpacity===0 || +s.opacity===0 ||
        (s.fill.startsWith('rgba(') && s.fill.endsWith(', 0)'));
    };
    const voiceKey=hud.getElementById('voice-key');
    const micRect=voiceKey.querySelector('.cap');
    const micPos=()=>hud.querySelector('svg').getCTM().inverse().multiply(voiceKey.getCTM());
    const inCorner=()=>Math.abs(micPos().e-736)<1 && Math.abs(micPos().f-60)<1;
    const keysVisible=()=>[...hud.querySelectorAll('.key-guide [data-hand]')].every(n=>n.getBoundingClientRect().width>0);
    check(keysVisible() && voiceKey.getBoundingClientRect().width>0 && inCorner(),'normal guide and mic in lower right');
    const voiceGrip=hud.querySelector('.key-guide [data-hand="left"] [data-key="left-grip"]');
    const micIcon=voiceGrip.querySelector('.action path');
    const micBox=micIcon.getBoundingClientRect();
    check(voiceGrip.querySelector('.action title').textContent==='语音' && micBox.width>0 && micBox.height>0,'left grip microphone');
    const gripPoint=[micBox.left+micBox.width/2,micBox.top+micBox.height/2];
    pointer('pointerdown',...gripPoint);
    check(voiceKey.dataset.phase==='listening' && voiceGrip.classList.contains('pressed'),'voice guide press');
    pointer('pointerup',...gripPoint);
    check(!voiceGrip.classList.contains('pressed') && text('draft')==='语音示例','voice guide release');
    reset.click();
    guideToggle.click();
    check(!keysVisible() && voiceKey.getBoundingClientRect().width>0 && inCorner(),'compact mic in same place');
    check(!micIcon.getBoundingClientRect().width,'hidden voice guide');
    tap(...gripPoint);
    check(!text('draft') && voiceKey.dataset.phase!=='listening','hidden voice guide is inactive');
    const micPoint=voiceKey.getScreenCTM();
    check(transparent(micRect),'idle microphone shows editor background');
    const blueMark=paintOf(hud.getElementById('word-mark'));
    pointer('pointerdown',micPoint.e,micPoint.f);
    check(voiceKey.dataset.phase==='listening' && visible(micRect) && paintOf(micRect)===blueMark,'recording matches candidate blue and opacity');
    paint('#ff995c');
    check(paintOf(micRect)===blueMark,'custom wheel highlight leaves recording blue');
    check(!visible(voiceKey.querySelector('text')) && !text('hint'),'no instructions while recording');
    pointer('pointerup',micPoint.e,micPoint.f);
    check(transparent(micRect) && text('draft')==='语音示例','microphone release in compact mode');
    pointer('pointerdown',micPoint.e,micPoint.f);
    pointer('pointercancel',micPoint.e,micPoint.f);
    check(transparent(micRect) && text('draft')==='语音示例','cancel microphone');
    byId('highlight-reset').click();
    guideToggle.click();
    check(keysVisible() && text('draft')==='语音示例','restore key guide keeps draft');
    reset.click();
    const hub=hud.querySelector('.entry .hub');
    function checkFive(root, state, color) {
      const cell=root.querySelector('.entry .hub');
      check(cell.classList.contains('active')===!!color,state+' active');
      for(const [selector,content] of [['.value','JKL'],['.sub','5']]) {
        const node=cell.querySelector(selector);
        const peer=root.querySelector('.entry .sector '+selector);
        check(visible(node) && node.textContent===content,state+' '+content);
        size(node,fontPx(peer),state+' '+content);
        for(const axis of ['x','y']) {
          check(+node.getAttribute(axis)===+peer.getAttribute(axis),state+' '+content+' '+axis);
        }
        const idleTone=selector==='.sub' && !root.querySelector('svg.dark') ? 'rgb(80, 80, 80)' : ink(peer);
        check(ink(node)===(color ?? idleTone),state+' '+content+' color');
      }
    }
    const white='rgb(255, 255, 255)', black='rgb(0, 0, 0)';
    checkFive(hud,'idle 5');
    const point=hub.getScreenCTM();
    pointer('pointerdown',point.e,point.f);
    checkFive(hud,'selected 5',white);
    check(text('composition')==='','preview 5 before release');
    paint('#ff995c');
    check(ink(hub.querySelector('.core'))==='rgb(255, 153, 92)','light highlight');
    checkFive(hud,'light highlight 5',black);
    pointer('pointerup',point.e,point.f);
    checkFive(hud,'center release');
    check(text('composition')==='5','commit 5 on release');
    reset.click();
    key('Digit6','keydown');
    const picked=hud.querySelector('.entry .sector.active');
    check(ink(picked.querySelector('.wedge'))==='rgb(255, 153, 92)' && ink(picked.querySelector('.sub'))==='rgb(0, 0, 0)','color stays after reset');
    byId('highlight-reset').click();
    check(ink(picked.querySelector('.wedge'))==='rgb(56, 56, 56)' && ink(picked.querySelector('.value'))==='rgb(255, 255, 255)','restore default');
    key('Digit6','keyup');
    reset.click();
    key('Digit5','keydown');
    checkFive(hud,'left trigger pressed',white);
    check(hud.querySelector('.key-guide [data-key="left-trigger"].pressed'),'physical left trigger');
    key('Digit5','keyup');
    checkFive(hud,'left trigger released');
    check(text('composition')==='5','trigger commits 5 once');
    reset.click();
    check(guideA()?.textContent.includes('退格') && !guideA().classList.contains('pressed'),'idle A guide');
    key('KeyA','keydown');
    check(guideA().classList.contains('pressed'),'physical A highlighted while held');
    key('KeyA','keyup');
    check(!guideA().classList.contains('pressed'),'physical A released');
    byId('demo').click();
    await new Promise(resolve=>setTimeout(resolve,4070));
    check(text('draft')==='你好','demo '+text('draft'));
    byId('practice').click();
    press('Backspace');
    check(text('draft')==='你','backspace');
    const dwell=()=>new Promise(resolve=>setTimeout(resolve,740));
    key('Digit5','keydown');
    await dwell();
    check(scope.getElementById('copy-result').textContent.includes('模拟复制完成 · 你'),'hold left trigger copies whole draft in simulation');
    key('Digit5','keyup');
    check(text('draft')==='你' && !text('composition'),'long copy does not enter 5');
    reset.click();
    const fields=scope.querySelectorAll('#symbol-editor input');
    check(fields.length===16,'all sixteen symbol slots');
    check([...fields].slice(8).map(node=>node.value).join('')==='"_()>_<^_^.——','second layer preserves literal punctuation');
    const edit=(index,value)=>{
      fields[index].value=value;
      fields[index].dispatchEvent(new Event('input',{bubbles:true}));
    };
    edit(0,'👨‍👩‍👦');
    edit(8,'——');
    check(auxValues()[0].textContent==='👨‍👩‍👦','grapheme sequence stays together');
    const bubble=hud.getElementById('layer-bubble');
    const bubbleOn=()=>bubble.getBoundingClientRect().width>0;
    key('ArrowUp','keydown');
    check(!bubbleOn(),'short punctuation no bubble');
    await new Promise(resolve=>setTimeout(resolve,320));
    const timer=aux().querySelector('.layer-timer');
    check(!bubbleOn() && +timer.getAttribute('stroke-dashoffset')>0 && +timer.getAttribute('stroke-dashoffset')<100 && +hud.getElementById('hold').getAttribute('width')===0,'dwell progress around the wheel hub only');
    await new Promise(resolve=>setTimeout(resolve,420));
    check(bubbleOn() && bubble.textContent.includes('第二层') && auxMode()==='symbols','hold while on punctuation shows second layer bubble');
    const centeredBubble=wheel=>{
      const shape=bubble.querySelector('circle');
      check(shape && !bubble.querySelector('path,rect'),'round hint without a box or pointer');
      const b=shape.getBoundingClientRect(), w=wheel.querySelector('.core').getBoundingClientRect();
      check(Math.abs(b.width-b.height)<.1 && b.width<w.width && Math.abs(b.left+b.right-w.left-w.right)<1 && Math.abs(b.top+b.bottom-w.top-w.bottom)<1,'round hint stays inside the wheel hub');
      check(getComputedStyle(wheel.querySelector('.hub')).visibility==='hidden','original hub content hidden');
    };
    centeredBubble(aux());
    key('ArrowRight','keydown');
    check(!bubbleOn() && getComputedStyle(aux().querySelector('.hub')).visibility!=='hidden','moving to adjacent symbol dismisses bubble');
    key('ArrowUp','keyup');key('ArrowRight','keyup');
    check(text('draft')==='。' && auxMode()==='symbols','cancel bubble inputs new direction once');
    key('ArrowUp','keydown');
    await dwell();
    key('ArrowUp','keyup');
    check(!bubbleOn() && text('draft')==='。' && auxMode()==='symbols2' && auxValues()[0].textContent==='——','switch layer without inserting previous symbol');
    press('ArrowUp');
    check(text('draft')==='。——','custom second layer writes complete symbol');
    key('Digit1','keydown');
    await dwell();
    check(bubbleOn() && bubble.textContent.includes('第一层'),'mode hold offers return to first layer');
    centeredBubble(hud.querySelector('.entry'));
    key('Digit1','keyup');
    check(auxMode()==='symbols','mode enters first layer');
    press('ArrowUp');
    check(text('draft')==='。——👨‍👩‍👦','custom emoji inserts in full');
    edit(0,'');
    check(auxValues()[0].textContent==='，','empty first slot restores default');
    scope.querySelector('#restore-symbols').click();
    reset.click();
    for(const digit of '943943')press('Digit'+digit);
    check(auxMode()==='candidates','composition takes over auxiliary wheel');
    key('ArrowUp','keydown');
    key('ArrowRight','keydown');
    const spellingBox=()=>hud.getElementById('composition').getBoundingClientRect();
    check(!editor.textContent.trim() && visible(caret) && text('composition')==='xie xie','draft empty, pinyin visible separately');
    check(spellingBox().top>field.getBoundingClientRect().bottom && spellingBox().bottom<strip.querySelector('.current .hit').getBoundingClientRect().top,'pinyin between draft and choices');
    check(label('right-trigger')==='确认选词' && hud.querySelector('[data-key="right-trigger"] .action').textContent==='确认','right trigger confirms');
    check(listOn() && highlighted()==='谢谢' && showAll().join('|')===auxValues().map(n=>n.textContent).filter(Boolean).join('|'),'list follows dual wheels');
    check(field.getBoundingClientRect().bottom < strip.getBoundingClientRect().top,'separate strip below editor');
    for(const color of ['#ff995c','#245eac']){
      paint(color);
      const chosen=hud.querySelector('.choices .active');
      const row=strip.querySelector('.current');
      check(paintOf(row.querySelector('.hit'))===paintOf(chosen.querySelector('.wedge')) &&
        ink(row.querySelector('text'))===ink(chosen.querySelector('.value')),'strip and sector share palette '+color);
    }
    byId('highlight-reset').click();
    const wheelY=aux().getBoundingClientRect().top;
    toggleList.click();
    check(!listOn() && text('composition')==='xie xie' && spellingBox().top>field.getBoundingClientRect().bottom && aux().querySelector('.sector.active .value').textContent==='谢谢' && aux().getBoundingClientRect().top===wheelY,'hide list without affecting gesture');
    toggleList.click();
    check(listOn() && highlighted()==='谢谢','restore selected term');
    const mark=hud.getElementById('word-mark');
    const marked=()=>visible(mark) && mark.getBoundingClientRect().width>0;
    check(mark && marked(),'candidate highlight visible');
    const [red,green,blue]=ink(mark).match(/[\d.]+/g).map(Number);
    check(blue>red && blue>green,'blue candidate highlight');
    key('ArrowRight','keyup');key('ArrowUp','keyup');
    check(!text('draft') && highlighted()==='谢谢' && aux().querySelector('.sector.active .value').textContent==='谢谢','releasing stick retains second word');
    tapHud(204,438);
    check(!text('draft') && highlighted()==='谢谢','candidate hub cannot commit');
    press('Space');
    check(text('draft')==='谢谢' && auxMode()==='symbols' && !text('composition'),'right trigger commits selection, clears pinyin and restores punctuation');
    check(!marked() && !listOn(),'candidate mark and strip hidden after commit');
    reset.click();
    press('Digit6');
    check(showAll().length===8 && showAll()[0]==='你','all eight slots on first page');
    press('KeyY');
    check(showAll().join('|')===auxValues().map(n=>n.textContent).filter(Boolean).join('|') && showAll()[0]==='每','next page replaces all slots');
    press('KeyX');
    check(showAll().length===8 && showAll()[7]==='年','previous page restored');
    const last=strip.querySelector('[data-index="7"] .hit').getBoundingClientRect();
    tap(last.left+last.width/2,last.top+last.height/2);
    check(!text('draft') && highlighted()==='年','tap selects without committing in dual wheel mode');
    press('Space');
    check(text('draft')==='年' && !listOn(),'confirm eighth slot with trigger');
    reset.click();
    key('ArrowUp','keydown');
    check(auxValues()[0].closest('.sector').classList.contains('active'),'auxiliary punctuation highlighted');
    key('ArrowUp','keyup');
    check(text('draft')==='，' && auxMode()==='symbols','auxiliary punctuation on release');
    tapHud(510,354);
    check(auxMode()==='digits' && top().textContent==='ABC' && mode()==='t9','switch digits without replacing Pinyin');
    check(aux().querySelector('.hub .sub').textContent==='数字','digits wheel center');
    nextMode('符号','after pointer switch');
    tapHud(204,320);
    press('Numpad2');press('Numpad9');press('Numpad0');
    check(text('draft')==='，1290','mouse and keypad in auxiliary digits');
    press('Digit6');press('Digit4');
    check(auxMode()==='candidates' && text('draft')==='，1290','number row still composes Pinyin');
    press('ArrowUp');
    check(text('draft')==='，1290' && editor.textContent.trim()==='，1290' && text('composition')==='ni' && visible(caret),'committed text and caret only');
    press('Space');
    check(text('draft')==='，1290你' && auxMode()==='symbols','Pinyin from auxiliary digits');
    nextMode('数字','after word selection');
    reset.click();
    key('Digit1','keydown');
    check(t9Labels[7].closest('.sector').classList.contains('active'),'mode key highlighted');
    nextMode('数字','before release');
    regular(t9Labels[7],'selected T9 mode key');
    size(t9Labels[7],28,'selected T9 mode key');
    key('Digit1','keyup');
    check(auxMode()==='digits' && mode()==='t9','keyboard auxiliary switch');
    nextMode('符号','in digits');
    press('Digit1');
    check(auxMode()==='symbols','switch back on release');
    nextMode('数字','back to symbols');
    press('Digit1');
    const button=key=>scope.querySelector('[data-key="'+key+'"]').click();
    byId('swap-buttons').click();
    check(auxMode()==='digits' && label('left-low')==='退格' && label('left-high')==='取消','swap buttons');
    check(guideA().textContent.includes('9'),'swapped A guide in numeric mode');
    button('right-low');button('right-high');
    check(text('draft')==='90','physical A/B');
    button('left-low');
    check(text('draft')==='9','physical X');
    button('left-high');
    check(auxMode()==='symbols','physical Y');
    nextMode('数字','after cancellation');
    check(guideA().textContent.includes('左移'),'swapped A guide without candidates');
    reset.click();
    for(const digit of '644')press('Digit'+digit);
    check(guideA().textContent.includes('上页'),'swapped A guide with candidates');
    byId('swap').click();
    check(entryX(204),'move Pinyin to left');
    press('Digit2');tapHud(318,438);press('ArrowUp');press('Space');
    check(text('draft')==='你好' && label('left-high')==='取消','independent swaps');
    nextMode('数字','reversed hands');
    byId('swap-buttons').click();
    check(label('right-low')==='退格' && text('draft')==='你好','restore face buttons');
    check(guideA().textContent.includes('退格'),'restored A guide');
    const grip=(hand,type)=>scope.querySelector('.hand[data-hand="'+hand+'"] [data-key="'+hand+'-grip"]')
      .dispatchEvent(new PointerEvent(type,{button:0,pointerId:4,bubbles:true}));
    const tip=()=>scope.querySelector('#tip').textContent;
    grip('left','pointerdown');
    check(text('draft')==='你好' && tip().includes('松开左握把'),'hold left grip to simulate speech');
    grip('left','pointerup');
    check(text('draft')==='你好语音示例','voice release inserts into draft only');
    await openQuick('KeyB');
    press('ArrowDown');press('KeyA');press('KeyA');
    check(on(1),'preview active before manual send');
    press('KeyB');
    check(text('draft')==='你好语音示例','enabling live preview keeps draft');
    const hold=scope.querySelector('#right-hold');
    check(hold.checked && label('right-grip')==='长按发送','right grip defaults to hold');
    grip('right','pointerdown');
    check(text('hint').includes('按住右握把 0.5 秒') && text('draft')==='你好语音示例','hold delay displayed');
    await new Promise(resolve=>setTimeout(resolve,580));
    check(text('draft')==='你好语音示例','hold waits for release');
    grip('right','pointerup');
    check(!text('draft') && tip().includes('未发送'),'right grip release leaves draft empty');
    press('ArrowUp');
    check(hold.checked && text('draft')==='，','hold setting persists');
    grip('right','pointerdown');
    check(text('hint').includes('按住右握把 0.5 秒') && text('draft')==='，','second hold delay displayed');
    grip('right','pointerup');
    check(text('hint').includes('已取消发送') && text('draft')==='，','early release cancels in trainer');
    hold.click();
    grip('right','pointerdown');
    check(!text('draft') && tip().includes('未发送'),'right grip simulates sending on press');
    grip('right','pointerup');
    check(!text('draft') && label('right-grip')==='模拟发送','switch back to immediate sending');
    byId('bar').click();
    check(entryX(400) && forcedList(),'single wheel locks full candidate list on');
    check(byId('bar').title.includes('双轮盘模式') && stage.getAttribute('aria-label')==='单轮盘模式','return to dual mode title');
    check(byId('swap').title.includes('右摇杆不参与选词') && scope.querySelector('#right-stick').textContent==='摇杆空闲',
      'left-hand entry frees right stick');
    nextMode('符号','single wheel');
    press('Digit1');
    check(mode()==='symbols','symbols');
    entryLabels().forEach(node=>regular(node,'symbol'));
    key('Digit1','keydown');
    check(top().closest('.sector').classList.contains('active'),'comma highlighted');
    regular(top(),'selected symbol');
    key('Digit1','keyup');
    check(text('draft')==='，','comma');
    key('Digit1','keydown');
    await new Promise(resolve=>setTimeout(resolve,750));
    key('Digit1','keyup');
    check(mode()==='symbols2' && top().textContent==='"' && text('draft')==='，','single wheel mode hold opens layer two');
    button('right-trigger');
    check(mode()==='digits','numbers');
    check(top().textContent==='1' && !sub.textContent,'large number keys');
    entryLabels().forEach(node=>size(node,49,'number'));
    press('Digit9');press('Digit0');
    check(text('draft')==='，90','90');
    button('left-trigger');
    check(mode()==='t9','return from horizontal digits');
    reset.click();
    for(const digit of '943943') press('Digit'+digit);
    check(highlighted()==='这些','bar default');
    check(label('left-low')==='上一个词' && label('left-high')==='下一个词','XY select by word');
    check(tip().includes('X / Y') && tip().includes('← →') && tip().includes('右扳机'),'single wheel practice keys');
    press('KeyY');
    check(highlighted()==='谢谢' && !text('draft'),'Y selects one word without commit');
    press('KeyX');
    check(highlighted()==='这些' && !text('draft'),'X goes back one word');
    byId('swap-buttons').click();
    check(label('right-low')==='上一个词' && label('right-high')==='下一个词','swapped AB select by word');
    check(tip().includes('A / B') && byId('swap-buttons').title.includes('长按 Y'),'swapped selection and settings keys');
    press('KeyB');
    check(highlighted()==='谢谢' && !text('draft'),'swapped B selects next word');
    press('KeyA');
    check(highlighted()==='这些' && !text('draft'),'swapped A selects previous word');
    byId('swap-buttons').click();
    press('ArrowRight');
    check(!text('draft') && highlighted()==='谢谢','right step without committing');
    hud.querySelectorAll('#strip [data-index] text').forEach(node=>size(node,32,'strip'));
    press('ArrowLeft');
    check(highlighted()==='这些','left step');
    press('ArrowRight');press('Space');
    check(text('draft')==='谢谢','space commits current choice');
    reset.click();
    byId('swap').click();
    check(byId('swap').title.includes('左摇杆不参与选词') && scope.querySelector('#left-stick').textContent==='摇杆空闲',
      'right-hand entry frees left stick');
    for(const digit of '943943') press('Digit'+digit);
    check(hud.getElementById('next').getBoundingClientRect().top > micRect.getBoundingClientRect().bottom,'strip clear of microphone');
    tapHud(762,209);
    check(highlighted()==='谢谢','next arrow');
    tapHud(32,209);
    check(highlighted()==='这些','previous arrow');
    const hit=hud.querySelector('[data-index="1"] .hit').getBoundingClientRect();
    tap(hit.left+hit.width/2,hit.top+hit.height/2);
    check(!text('draft') && highlighted()==='谢谢','tap only selects in horizontal mode');
    button('right-trigger');
    check(text('draft')==='谢谢','confirm bar selection on trigger');
    reset.click();
    press('Digit6');
    check(showAll().length===8 && highlighted()==='你','horizontal mode with full page');
    toggleList.click();
    check(forcedList() && showAll().length===8 && highlighted()==='你','disabled button cannot shorten a single wheel list');
    for(let i=0;i<6;i++)press('ArrowRight');
    check(highlighted()==='哪' && !text('draft'),'scrolling moves without submitting');
    toggleList.click();
    check(showAll().length===8 && highlighted()==='哪','full list preserves horizontal cursor');
    press('KeyY');press('KeyY');
    check(highlighted()==='每' && !text('draft'),'Y crosses page by one word');
    press('KeyX');
    check(highlighted()==='年' && !text('draft'),'X crosses page to last word');
    press('KeyX');
    press('Space');
    check(text('draft')==='哪','confirm after changing strip');
    reset.click();
    tapHud(515,427);tapHud(285,427);
    button('right-trigger');
    check(text('draft')==='你','centered wheel and trigger');
    byId('bar').click();
    check(entryX(596) && auxMode()==='symbols' && text('draft')==='你','restore both wheels without losing text');
    check(!toggleList.disabled && toggleList.getAttribute('aria-pressed')==='true','dual wheel preference was on');
    toggleList.click();
    press('Digit6');
    key('ArrowUp','keydown');key('ArrowLeft','keydown');
    key('ArrowLeft','keyup');key('ArrowUp','keyup');
    const wheelSelection=()=>aux().querySelector('.sector.active .value')?.textContent;
    check(!listOn() && wheelSelection()==='年','select eighth candidate with dual list off');
    await openQuick('KeyB');
    tapRow(4);
    check(chosen(4) && on(4) && byId('bar').getAttribute('aria-pressed')==='true' && byId('bar').disabled,
      'pointer toggles single wheel and updates locked bottom bar');
    press('KeyB');
    check(entryX(400) && forcedList() && showAll().length===8 && highlighted()==='年' &&
      text('draft')==='你' && text('composition')==='6','menu restores draft, pinyin, selected term and all candidates');
    press('KeyY');
    check(highlighted()==='每','selection crosses to next page after menu');
    await openQuick('KeyB');
    press('ArrowUp');press('ArrowUp');
    check(chosen(4) && on(4),'quick switch reflects single wheel mode');
    press('KeyA');
    check(!on(4) && byId('bar').getAttribute('aria-pressed')==='false' && toggleList.disabled,
      'switching back keeps controls disabled until menu closes');
    press('KeyB');
    check(entryX(596) && !toggleList.disabled && toggleList.getAttribute('aria-pressed')==='false' &&
      !listOn() && wheelSelection()==='每','restore hidden dual list and preserve selected page');
    byId('bar').click();
    check(forcedList() && highlighted()==='每','bottom switch preserves page and overrides hidden list');
    byId('bar').click();
    check(!toggleList.disabled && !listOn() && wheelSelection()==='每','bottom switch restores hidden preference');
    toggleList.click();
    check(highlighted()==='每','dual list remains adjustable');
    press('Space');
    check(text('draft')==='你每','confirm restored selection once');
    const holder=document.createElement('div');
    holder.style.cssText='position:absolute;left:-900px;top:0;width:800px;height:716px';
    document.body.append(holder);
    const lens=mountHud(holder,{showCandidateList:false});
    const list=['我们等会儿见','好久不见','周末一起出去玩','没关系','一起出去散散步吧','嗯','可以','现在有时间过来吗'];
    const vm={mode:'t9',auxMode:'candidates',left:['2','3','6','9','8','7','4','1'],center:'5',leftIndex:null,
      right:list,rightIndex:0,page:1,more:true,composition:'wo men deng hui er jian',text:'',caret:0,ready:true,progress:0};
    lens.render(vm);
    const dial=holder.firstChild.shadowRoot;
    check(!dial.getElementById('strip').getBoundingClientRect().height,'HUD respects hidden dual list');
    check(!dial.getElementById('editor').textContent.trim() && dial.getElementById('composition').textContent===vm.composition,'pinyin outside draft');
    const labels=dial.querySelectorAll('.choices .sector .value');
    check(labels.length===8,'candidate count');
    for (const [right,rightIndex] of [[list,0],[['明天一起走',...list.slice(1)],7]]) {
      lens.render({...vm,right,rightIndex});
      labels.forEach((label,i)=>{
        check(label.textContent===right[i],'candidate truncated '+i);
        size(label,28,'candidate');
        const rows=Math.ceil(right[i].length/3);
        check((label.querySelectorAll('tspan').length||1)===rows,'candidate line count '+i);
        const box=label.getBBox();
        // Allow 30 units for each extra baseline and some font metric variation.
        check(box.width>0 && box.width<94 && box.height>0 && box.height<=42+30*(rows-1),
          'candidate overflow '+i+' '+box.width+' '+box.height);
      });
    }
    for (const rightIndex of [0,4,7]) {
      lens.render({...vm,candidateBar:true,rightIndex});
      const options=dial.querySelectorAll('#strip [data-index] text');
      check(options.length===8 && dial.getElementById('strip').getBoundingClientRect().height>0 &&
        dial.querySelector('#strip .current text').textContent===list[rightIndex],
        'single wheel always shows complete strip even with showCandidateList false');
      for (const node of options) {
        const i=Number(node.closest('[data-index]').dataset.index);
        check(node.textContent===list[i],'strip truncated '+i);
        size(node,32,'strip');
        const box=node.getBBox();
        const hit=node.closest('[data-index]').querySelector('.hit').getBBox();
        check(box.width>0 && box.width<=hit.width && box.height>0 && box.height<=hit.height+4,
          'strip overflow '+i+' '+box.width+' '+box.height);
      }
    }
    lens.render(vm);
    check(!dial.getElementById('strip').getBoundingClientRect().height,'HUD restores hidden preference after single wheel');
    lens.setCandidateList(true);
    for(const index of [0,3,5,7]){
      lens.render({...vm,splitGrips:true, text:'那就吧！',caret:2,rightIndex:index});
      const active=dial.querySelector('#strip .current text');
      const fieldBox=dial.getElementById('field').getBoundingClientRect();
      const spelling=dial.getElementById('composition').getBoundingClientRect();
      const draft=dial.getElementById('draft');
      const cursor=dial.getElementById('caret');
      check(active.textContent===list[index] && dial.getElementById('editor').textContent.trim()==='那就吧！','candidate outside committed sentence '+index);
      check(visible(cursor) && Math.abs(+cursor.getAttribute('x')-42-draft.getSubStringLength(0,2))<1,'caret remains in middle of draft '+index);
      check(spelling.top>fieldBox.bottom && spelling.bottom<dial.querySelector('#strip .hit').getBoundingClientRect().top,'pinyin separate above long words '+index);
      const hits=[...dial.querySelectorAll('#strip [data-index] .hit')].map(node=>node.getBoundingClientRect());
      check(hits.length===8 && hits.every((a,i)=>hits.slice(i+1).every(b=>a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top)),'distinct candidate hit areas '+index);
    }
    const idle={...vm,right:[],rightIndex:null,composition:'',swapSticks:true};
    const longText='这是一个足够长的候选词用来验证右下角没有文字重叠';
    lens.render({...vm,splitGrips:true,right:[longText],rightIndex:0});
    const edge=dial.querySelector('#voice-key .cap').getBoundingClientRect().left;
    check(!dial.getElementById('editor').textContent.trim() && dial.querySelector('#strip .current text').textContent===longText,'long term stays in strip');
    lens.render({...idle,composition:'ni hao',splitGrips:true});
    check(dial.getElementById('composition').getBoundingClientRect().top>dial.getElementById('field').getBoundingClientRect().bottom && !dial.getElementById('strip').getBoundingClientRect().height,'no match still shows code below field');
    lens.render({...idle,splitGrips:true,text:longText,caret:longText.length});
    check(dial.getElementById('draft').getBoundingClientRect().right<edge,'long draft leaves room for microphone');
    // 用旧的逐字裁剪顺序作对照，测量次数只统计实际编辑器。
    {
      const draft=dial.getElementById('draft'), cursor=dial.getElementById('caret');
      const measure=draft.getComputedTextLength;
      const probe=draft.cloneNode(false);
      probe.removeAttribute('id');
      probe.style.fontSize=getComputedStyle(draft).fontSize;
      probe.style.visibility='hidden';
      draft.after(probe);
      const units=Array.from({length:80},(_,i)=>['你','好','宽','i','e\u0301','👩‍💻','。'][i%7]);
      for(const [pos,splitGrips] of [[40,true],[0,false],[80,true],[5,false],[75,true]]) {
        const text=units.join(''), caret=units.slice(0,pos).join('').length;
        const width=splitGrips?636:716;
        let reads=0;
        draft.getComputedTextLength=()=>{ reads++; return measure.call(draft); };
        try { lens.render({...idle,splitGrips,text,caret}); }
        finally { delete draft.getComputedTextLength; }
        check(reads>0 && reads<=9,'long draft width read count '+pos+' '+reads);
        const left=units.slice(Math.max(0,pos-36),pos), right=units.slice(pos,pos+36);
        let prefix;
        while(true) {
          prefix=(left.length<pos?'…':'')+left.join('');
          probe.textContent=prefix+right.join('')+(right.length<units.length-pos?'…':'');
          if(probe.getComputedTextLength()<=width || !(left.length || right.length)) break;
          if(left.length>right.length) left.shift();
          else right.pop();
        }
        check(draft.textContent===probe.textContent && measure.call(draft)<=width,'long draft graphemes and width '+pos);
        const expectedX=42+(prefix?probe.getSubStringLength(0,prefix.length):0);
        check(visible(cursor) && Math.abs(+cursor.getAttribute('x')-expectedX)<1,'long draft caret '+pos);
      }
      probe.remove();
    }
    const speech={...idle,text:'原来的正文',caret:5,splitGrips:true,voicePhase:'listening',dictation:'语音临时结果',feedback:'正在听写 · 松开左握把结束',ready:false};
    lens.setKeyGuide(false);
    lens.setHighlight('#87335f');
    lens.render(speech);
    const liveMark=dial.getElementById('word-mark');
    const recognition=dial.getElementById('voice-key');
    const liveCap=recognition.querySelector('.cap');
    check(visible(liveMark) && dial.getElementById('dictation').textContent===speech.dictation,'partial dictation blue mark');
    check(paintOf(liveMark)===blueMark && paintOf(liveCap)===blueMark,'custom highlight leaves transcript and microphone blue');
    check(liveMark.getBoundingClientRect().top>dial.getElementById('field').getBoundingClientRect().bottom,'blue mark leaves committed text alone');
    lens.render({...speech,voicePhase:'processing',dictation:''});
    check(transparent(liveCap),'recognition shows editor background');
    check(visible(recognition.querySelector('text')) && !visible(recognition.querySelector('.mic')) &&
      recognition.querySelector('text').textContent==='识别中','processing with no recording icon');
    lens.setKeyGuide(true);
    lens.render({...idle,text:'原来的正文语音临时结果',caret:11});
    check(!visible(liveMark),'no blue mark on committed text');
    const status=()=>dial.getElementById('hint').textContent;
    lens.render({...idle,rightDeclared:false,rightAnalog:false});
    check(status().includes('托盘'),'stale action manifest');
    lens.render({...idle,rightDeclared:true,rightAnalog:false});
    check(status().includes('未绑定'),'unbound right axis');
    lens.render({...idle,rightDeclared:true,rightAnalog:true,innerPending:true});
    check(!status() && dial.querySelector('.entry .hub.pending'),'gentle push feedback');
    lens.render({...idle,rightDeclared:true,rightAnalog:true,innerPending:false,leftIndex:8});
    check(dial.querySelector('.entry .hub.active:not(.pending)'),'ready to commit 5');
    const core=dial.querySelector('.entry .hub .core');
    for(const [hex,rgb,fg] of [['#245EAC','rgb(36, 94, 172)',white],['#ff995c','rgb(255, 153, 92)',black]]) {
      lens.render({...idle,leftIndex:8});
      lens.setHighlight(hex);
      checkFive(dial,'shared highlight '+hex,fg);
      const centerPaint=paintOf(core);
      check(ink(core)===rgb,'center highlight '+hex);
      lens.render({...idle,leftIndex:2});
      const sector=dial.querySelector('.entry .sector.active');
      check(paintOf(sector.querySelector('.wedge'))===centerPaint && ink(sector.querySelector('.value'))===fg,
        'sector matches center '+hex);
    }
    lens.setHighlight('url(#bad)');
    lens.render({...idle,leftIndex:8});
    check(ink(core)==='rgb(56, 56, 56)','safe invalid color fallback');
    const layered={...idle,layerHint:{wheel:'entry',slot:7,target:'symbols2'}};
    const overlay={...idle,quick:{index:0,close:true,showTyping:true,autoSend:false}};
    lens.render(overlay);
    check(dial.getElementById('quick').style.display!=='none' && dial.querySelector('#quick-close.aimed'),'flat fallback close target');
    lens.render({...overlay,spatialMenu:true});
    check(dial.getElementById('quick').style.display==='none' && dial.querySelector('#typing.dimmed'),'single spatial menu and dimmed background');
    const topLayer=document.createElement('div');
    topLayer.style.cssText='position:fixed;top:0;left:200px;width:800px;height:716px;';
    document.body.append(topLayer);
    const front=mountHud(topLayer,{overlayOnly:true});
    front.render({quick:overlay.quick,dark:true});
    const frontDom=topLayer.firstElementChild.shadowRoot;
    const bounds=frontDom.getElementById('quick-close').querySelector('rect').getBoundingClientRect();
    check(frontDom.getElementById('typing').style.display==='none' && bounds.width===70 &&
      bounds.x===200+657-35 && bounds.y===112-35,'spatial menu uses exact same close bounds');
    const lastRow=frontDom.querySelector('[data-quick-index="4"]');
    for(const candidateBar of [true,false]) {
      front.render({quick:{index:4,candidateBar},dark:true});
      check(lastRow.getAttribute('aria-checked')===String(candidateBar),'spatial menu updates wheel switch');
      const last=lastRow.querySelector('.quick-focus').getBoundingClientRect();
      check(last.top+last.height/2===464,'fifth row position');
    }
    for(const extra of [{confirm:true},{note:'设置未生效，请重试'}]) {
      front.render({quick:{index:1,...extra},dark:true});
      const notice=frontDom.querySelector(extra.confirm ? '#quick-confirm rect' : '#quick-note').getBoundingClientRect();
      const guide=frontDom.getElementById('quick-guide').getBoundingClientRect();
      const menu=frontDom.querySelector('#quick > .frost').getBoundingClientRect();
      check(frontDom.querySelector('[data-quick-index="5"]').getBoundingClientRect().bottom<notice.top && notice.bottom<guide.top &&
        guide.bottom<menu.bottom && menu.bottom<716,'six-row menu fits the spatial texture');
    }
    front.dispose();topLayer.remove();
    lens.render(layered);
    const flat=dial.getElementById('layer-bubble');
    check(flat.style.display!=='none','fallback visible before texture ready');
    lens.render({...layered,spatialHint:true});
    check(flat.style.display==='none' && dial.querySelector('.entry.changing-layer'),'suppress both flat copies');
    lens.render(layered);
    check(flat.style.display!=='none','flat fallback on texture loss');
    const atlasRoot=document.createElement('div');
    document.body.append(atlasRoot);
    const atlas=mountHud.testSheet(atlasRoot);
    const faces=atlasRoot.firstElementChild.shadowRoot.querySelectorAll('.symbol-bubble');
    const face1=faces[0].querySelector('circle'),face2=faces[1].querySelector('circle');
    check(faces.length===2 && faces[0].textContent.includes('第一层') && faces[1].textContent.includes('第二层'),'matching UV targets');
    check(face1.getBoundingClientRect().bottom < face2.getBoundingClientRect().top && ink(face1)==='rgb(56, 56, 56)','sheet no overlap');
    atlas.theme(true);
    check(ink(face2)==='rgb(189, 211, 228)','sheet accepts dark theme');
    const guideKeys=[...dial.querySelectorAll('.key-guide [data-key]')];
    const iconColors=()=>guideKeys.map(node=>[...node.querySelectorAll('.face,.glyph,.action,.device-shell')].map(icon=>{
      const style=getComputedStyle(icon);
      return style.fill+' '+style.stroke;
    }).join('/')).join('|');
    check(guideKeys.length===8,'four control hints per hand');
    for(const dark of [false,true]) for(const candidateBar of [false,true]){
      const state={...vm,dark,candidateBar,splitGrips:true};
      lens.setHighlight('auto');
      lens.render(state);
      const colors=iconColors();
      lens.render({...state,heldKeys:guideKeys.map(node=>node.dataset.key)});
      check(colors===iconColors(),'button caps and actions keep their colors while pressed');
      for(const node of guideKeys){
        const mark=getComputedStyle(node.querySelector('.press-mark'));
        check(mark.fill==='rgb(144, 144, 144)' && +mark.fillOpacity>0 && +mark.fillOpacity<1 &&
          +mark.opacity===1,'translucent gray press '+node.dataset.key);
      }
      lens.render(state);
      check(!dial.querySelector('.key-guide .pressed'),'all controls released');
      const selected=dial.querySelector('#strip .current');
      check(ink(selected.querySelector('.hit'))===(dark?'rgb(155, 204, 255)':'rgb(13, 122, 255)') &&
        ink(selected.querySelector('text'))===(dark?'rgb(16, 38, 65)':white),'blue for selected candidate in each theme');
      check(ink(dial.getElementById('word-mark'))===(dark?'rgb(112, 176, 255)':'rgb(121, 180, 255)'),'original pinyin blue');
      lens.setHighlight('#ff995c');
      check(ink(selected.querySelector('.hit'))==='rgb(255, 153, 92)' &&
        ink(selected.querySelector('text'))===black,'manual choice still overrides candidate blue');
    }
    for(const [value,light,dark] of [
      ['auto','rgb(56, 56, 56)','rgb(189, 211, 228)'],
      ['#222827','rgb(34, 40, 39)','rgb(34, 40, 39)'],
      ['#245EAC','rgb(36, 94, 172)','rgb(36, 94, 172)'],
      ['#8C2771','rgb(140, 39, 113)','rgb(140, 39, 113)']
    ]) {
      lens.setHighlight(value);
      for (const mode of [false,true,false]) {
        lens.render({...idle,leftIndex:8,dark:mode});
        check(ink(core)===(mode?dark:light),'center theme '+value);
        lens.render({...idle,leftIndex:2,dark:mode});
        check(ink(dial.querySelector('.entry .sector.active .wedge'))===(mode?dark:light),'sector theme '+value);
        if (value==='auto') check(ink(dial.querySelector('.entry .sector.active .value'))===(mode?'rgb(34, 34, 34)':white),'selected text follows automatic palette');
      }
    }
    atlas.dispose();
    atlasRoot.remove();
    lens.dispose();
    holder.remove();
    output.textContent='PASS';
  } catch (e) {output.textContent='FAIL '+e.message;}
};
// Edge headless virtual time may only draw the first animation frame.
// Drive the same trainer loop with a timer while testing dwell across frames.
const timed=source.replace('return mountHud})();','mountHud.testSheet=mountBubbleSheet;return mountHud})();').replace('const app = document.getElementById',`
const requestAnimationFrame=fn=>setTimeout(()=>fn(performance.now()),16);
const cancelAnimationFrame=clearTimeout;
const app = document.getElementById`);
writeFileSync('dist/vrstick-preview-test.html',timed.replace('</script>',()=>';('+test+')();</script>'));
