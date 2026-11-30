// Metres: player stays at the origin; only the ground pattern scrolls backwards.
// Repeat the material every 600m so rebasing never changes a visible tile or grass patch.
(function () {
  const canvas = document.createElement('canvas');
  let gl, program, scenery, sceneryBuffer, groundBuffer, sceneryCount=0, segment=null;
  let bodyBuffer,bodyCount=0;
  let companionProgram,companionBuffer,companionTexture,companionImage=null,companionSource=null;
  let distance = 0, heading = null, yaw = 0, pitch = 0, stamp = -Infinity, walking=false;
  let seed=Math.random()*10000;
  const limit = 2 * Math.PI / 180;
  const maxDown=65*Math.PI/180;
  const companionPosition={x:.85,z:.35};
  function drawCompanion(eye,aspect){
    const g=companionSource?.();
    if(!g?.image?.complete||!g.image.naturalWidth||g.image.bad)return;
    gl.useProgram(companionProgram);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,companionTexture);
    if(companionImage!==g.image){
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,g.image);companionImage=g.image;
    }
    const frame=walking?Math.floor(distance/.65*8)%8:0;
    // Sheet includes transparent headroom: scale the visible figure to about 1.65m.
    const s=2.05/g.groundRow,w=g.frameWidth*s,top=g.groundRow*s,bottom=(g.groundRow-g.image.height)*s;
    const {x,z}=companionPosition,L=Math.hypot(x,z),rx=z/L,rz=-x/L;
    const a=[x-rx*w/2,z-rz*w/2],b=[x+rx*w/2,z+rz*w/2];
    const u0=frame*g.frameWidth/g.image.width,u1=(frame+1)*g.frameWidth/g.image.width,v=[];
    for(const [p,y,u,t] of [[a,bottom,u0,1],[b,bottom,u1,1],[b,top,u1,0],[a,bottom,u0,1],[b,top,u1,0],[a,top,u0,0]])v.push(p[0],y,p[1],u,t);
    gl.bindBuffer(gl.ARRAY_BUFFER,companionBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(v),gl.DYNAMIC_DRAW);
    // Previous mesh attributes must not read past this six-vertex sprite buffer.
    for(let i=0;i<gl.getParameter(gl.MAX_VERTEX_ATTRIBS);i++)gl.disableVertexAttribArray(i);
    for(const [name,size,offset] of [['pos',3,0],['uv',2,12]]){const a=gl.getAttribLocation(companionProgram,name);gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,size,gl.FLOAT,false,20,offset);}
    gl.uniform2f(gl.getUniformLocation(companionProgram,'look'),yaw,pitch);
    gl.uniform1f(gl.getUniformLocation(companionProgram,'eye'),eye*.032);
    gl.uniform1f(gl.getUniformLocation(companionProgram,'aspect'),aspect);
    gl.uniform1i(gl.getUniformLocation(companionProgram,'image'),0);
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES,0,6);gl.disable(gl.BLEND);
  }
  function buildBody(){
    const v=[];
    // Body centred below the eyes; ankles under hips, toes extend only from the feet.
    // The torso occludes the legs naturally; never move feet forward to reveal them.
    // Fixed in player space, never translated with the moving park.
    function ellipsoid(x,y,z,rx,ry,rz,color){
      const point=(a,b)=>[x+rx*Math.sin(a)*Math.cos(b),y+ry*Math.cos(a),z+rz*Math.sin(a)*Math.sin(b)];
      for(let i=0;i<12;i++)for(let j=0;j<20;j++){
        const a=i*Math.PI/12,b=j*Math.PI/10;
        const p=point(a,b),q=point(a+Math.PI/12,b),r=point(a+Math.PI/12,b+Math.PI/10),s=point(a,b+Math.PI/10);
        const shade=.78+.22*Math.max(0,Math.cos(a)*.7+Math.sin(a)*Math.sin(b)*.3);
        for(const t of [p,q,r,p,r,s])v.push(...t,...color.map(n=>n*shade));
      }
    }
    const skin=[.79,.59,.43],shorts=[.20,.27,.34],shirt=[.12,.14,.19],sandal=[.10,.105,.11];
    for(const side of [-1,1]){
      const x=side*.20;
      ellipsoid(x,.28,.04,.085,.23,.09,skin);
      ellipsoid(x,.045,.045,.095,.035,.19,sandal);
      ellipsoid(x,.09,.065,.085,.055,.16,skin);
      for(let i=0;i<5;i++)ellipsoid(x+side*(i-2)*.03,.08,.205-Math.abs(i-1)*.012,.020,.03,.035,skin);
      ellipsoid(x,.14,.095,.095,.018,.035,sandal);
      ellipsoid(x,.15,-.055,.085,.022,.035,sandal);
      ellipsoid(x,.63,-.015,.14,.23,.15,shorts);
    }
    // Open-ended shirt surface runs off the lower view, rather than a detached sphere.
    const rings=[[.79,.26,.15],[.88,.27,.16],[1.02,.25,.16],[1.18,.235,.14],[1.34,.23,.105]];
    // Broad, shallow front instead of a round central bulge; constant at every pitch.
    const front=a=>{const s=Math.sin(a);return s>0?Math.pow(s,.4):s;};
    for(let row=0;row<rings.length-1;row++)for(let j=0;j<48;j++){
      const point=(r,angle)=>{const [y,rx,rz]=rings[r];return [rx*Math.cos(angle),y,-.08+rz*front(angle)];};
      const a=j*Math.PI/24,b=(j+1)*Math.PI/24;
      const p=point(row,a),q=point(row+1,a),r=point(row+1,b),t=point(row,b);
      const light=.86+.12*Math.sin(a)+.035*Math.sin(a*9+row*2);
      for(const pos of [p,q,r,p,r,t])v.push(...pos,...shirt.map(n=>n*light));
    }
    // Close the upper shirt so the near view cannot see through the torso.
    for(let j=0;j<48;j++){
      const a=j*Math.PI/24,b=(j+1)*Math.PI/24;
      for(const pos of [[0,1.34,-.08],[.23*Math.cos(a),1.34,-.08+.105*front(a)],[.23*Math.cos(b),1.34,-.08+.105*front(b)]])v.push(...pos,...shirt);
    }
    bodyBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,bodyBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(v),gl.STATIC_DRAW);bodyCount=v.length/6;
  }
  // The circle is fixed on the path's forward bearing, while the cross follows the head.
  function target(){
    const z=Math.cos(yaw)*Math.cos(pitch);
    return {z,x:-Math.sin(yaw)/z,y:-Math.cos(yaw)*Math.sin(pitch)/z};
  }
  function aligned(){const t=target();return t.z>0&&Math.hypot(t.x,t.y)<=Math.tan(limit);}
  function drawAngles(ctx,left,w,h){
    const unit=Math.max(1,Math.min(w/422,h/390)),cx=left+w/2,cy=h/2,scale=w/1.32;
    const yawDeg=yaw*180/Math.PI,pitchDeg=pitch*180/Math.PI;
    const label=(n,negative,positive)=>Math.abs(n)<.05?'0°':`${n<0?negative:positive} ${Math.abs(n).toFixed(1)}°`;
    ctx.save();ctx.beginPath();ctx.rect(left,0,w,h);ctx.clip();
    ctx.font=`${11*unit}px system-ui`;ctx.lineWidth=unit;
    ctx.fillStyle='#edfff7';ctx.strokeStyle='rgba(237,255,247,.8)';
    ctx.shadowColor='#142b21';ctx.shadowBlur=3*unit;
    // Instrument tapes: centre index is the current angle, 5° ticks / 10° labels.
    for(const y of [h*.09,h*.91]){
      const sign=y<cy?1:-1;
      ctx.beginPath();ctx.moveTo(left+w*.15,y);ctx.lineTo(left+w*.85,y);ctx.stroke();
      for(let deg=-180;deg<180;deg+=5){
        const delta=Math.atan2(Math.sin(deg*Math.PI/180-yaw),Math.cos(deg*Math.PI/180-yaw));
        if(Math.abs(delta)>Math.PI/3)continue;
        const x=cx+Math.tan(delta)*scale;if(x<left+w*.15||x>left+w*.85)continue;
        const major=deg%10===0;
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x,y+sign*(major?7:4)*unit);ctx.stroke();
        if(major){ctx.textAlign='center';ctx.textBaseline=sign>0?'top':'bottom';ctx.fillText(deg===0?'0°':`${deg<0?'左':'右'}${Math.abs(deg)}°`,x,y+sign*10*unit);}
      }
      ctx.beginPath();ctx.moveTo(cx-3*unit,y-sign*5*unit);ctx.lineTo(cx,y);ctx.lineTo(cx+3*unit,y-sign*5*unit);ctx.stroke();
    }
    for(const x of [left+w*.08,left+w*.92]){
      const sign=x<cx?1:-1;
      ctx.beginPath();ctx.moveTo(x,h*.24);ctx.lineTo(x,h*.76);ctx.stroke();
      for(let deg=-90;deg<=90;deg+=5){
        const delta=deg*Math.PI/180-pitch;if(Math.abs(delta)>Math.PI/3)continue;
        const y=cy-Math.tan(delta)*scale;if(y<h*.24||y>h*.76)continue;
        const major=deg%10===0;
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+sign*(major?7:4)*unit,y);ctx.stroke();
        if(major){ctx.textAlign=sign>0?'left':'right';ctx.textBaseline='middle';ctx.fillText(deg===0?'0°':`${deg<0?'下':'上'}${Math.abs(deg)}°`,x+sign*10*unit,y);}
      }
      ctx.beginPath();ctx.moveTo(x-sign*5*unit,cy-3*unit);ctx.lineTo(x,cy);ctx.lineTo(x-sign*5*unit,cy+3*unit);ctx.stroke();
    }
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=`${12*unit}px system-ui`;
    ctx.fillText(`轉頭 ${label(yawDeg,'左','右')}  ｜  ${label(pitchDeg,'低頭','抬頭')}`,cx,h*.2);
    ctx.font=`${10*unit}px system-ui`;
    ctx.fillText(heading===null?'等待頭部感測':pitch<=-maxDown?'已達低頭上限 65°':'左右 0°＝進入方向 · 低頭上限 65°',cx,h*.82);
    ctx.restore();
  }
  function buildScenery(base){
    const v=[];
    const tri=(a,b,c,color)=>{for(const p of [a,b,c])v.push(...p,...color);};
    function box(x,y,z,w,h,d,color){
      const p=[[x-w/2,y,z-d/2],[x+w/2,y,z-d/2],[x+w/2,y+h,z-d/2],[x-w/2,y+h,z-d/2],
        [x-w/2,y,z+d/2],[x+w/2,y,z+d/2],[x+w/2,y+h,z+d/2],[x-w/2,y+h,z+d/2]];
      for(const [a,b,c,d,k] of [[0,1,2,3,.8],[5,4,7,6,.9],[4,0,3,7,.75],[1,5,6,2,.85],[3,2,6,7,1]]){
        const shade=color.map(n=>n*k);tri(p[a],p[b],p[c],shade);tri(p[a],p[c],p[d],shade);
      }
    }
    function crown(x,y,z,r,color){
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4,b=(i+1)*Math.PI/4;
        const p=[x+Math.cos(a)*r,y,z+Math.sin(a)*r],q=[x+Math.cos(b)*r,y,z+Math.sin(b)*r];
        const c=color.map(n=>n*(.76+.24*(i/7)));
        tri(p,q,[x,y+r*1.3,z],c);tri(q,p,[x,y-r*.65,z],c);
      }
    }
    const rand=(n)=>{const x=Math.sin(n*127.1+seed)*43758.5453;return x-Math.floor(x);};
    for(let i=base-7;i<=base+7;i++)for(const side of [-1,1]){
      const id=((i%150)+150)%150*19+(side+1)*3;
      const z=(i-base)*4+rand(id)*2,x=side*(2+rand(id+1)*3.7),kind=rand(id+2);
      if(kind<.48){
        const h=2.5+rand(id+3)*1.6;
        box(x,0,z,.22,h,.22,[.38,.27,.17]);
        crown(x,h,z,1+rand(id+4)*.6,[.23,.43,.22]);
        crown(x,h+.6,z,.85,[.32,.51,.24]);
      }else if(kind<.76){
        crown(x,.45,z,.65,[.32,.49,.22]);crown(x+.35,.3,z+.35,.4,[.42,.56,.25]);
      }else{
        const bx=side*2.05,wood=[.57,.37,.21],metal=[.22,.27,.25];
        for(const dz of [-.6,.6])box(bx,0,z+dz,.48,.48,.09,metal);
        for(const dx of [-.18,0,.18])box(bx+dx,.48,z,.16,.07,1.65,wood);
        for(const dz of [-.68,.68])box(bx+side*.24,.45,z+dz,.06,.65,.06,metal);
        for(const y of [.74,.96])box(bx+side*.24,y,z,.08,.16,1.65,wood);
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,sceneryBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(v),gl.STATIC_DRAW);
    sceneryCount=v.length/6;segment=base;
  }
  function init() {
    if (gl) return true;
    gl = canvas.getContext('webgl', { alpha: false, antialias: false });
    if (!gl) return false;
    function shader(type, source) {
      const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
      return s;
    }
    program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, `attribute vec2 pos;varying vec2 uv;void main(){uv=pos;gl_Position=vec4(pos,0.,1.);}`));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `precision highp float;
      varying vec2 uv;uniform vec2 look;uniform float scroll,aspect,eye;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      void main(){
        vec3 fog=vec3(.73,.79,.76);
        float sy=sin(look.x),cy=cos(look.x),sp=sin(look.y),cp=cos(look.y);
        vec3 forward=vec3(sy*cp,sp,cy*cp),right=vec3(cy,0.,-sy),up=vec3(-sy*sp,cp,-cy*sp);
        vec3 ray=normalize(forward+right*uv.x*.66+up*uv.y*.66/aspect);
        vec3 col=fog;
        if(ray.y<-.0001){
          float t=-1.65/ray.y;
          vec2 ground=vec2(eye*cy,-eye*sy)+ray.xz*t;
          vec2 p=ground+vec2(0.,scroll); // Moving scenery; camera position never advances.
          float d=length(ray.xz*t);
          if(d<25.){
            if(abs(p.x)<1.2){
              vec2 tile=vec2(p.x/.4,(p.y+mod(floor(p.x/.4),2.)*.3)/.6);
              vec2 f=fract(tile);float joint=step(.025,min(min(f.x,1.-f.x),min(f.y,1.-f.y)));
              col=mix(vec3(.39,.42,.39),vec3(.65,.64,.59)+hash(vec2(floor(tile.x),mod(floor(tile.y),1000.)))*.065,joint);
            }else if(abs(p.x)<1.32){col=vec3(.49,.52,.46);}
            else{float n=hash(vec2(floor(p.x*90.),mod(floor(p.y*90.),54000.)));col=mix(vec3(.22,.36,.16),vec3(.36,.49,.23),n);}
            col=mix(col,fog,smoothstep(8.,25.,d));
          }
        }
        gl_FragColor=vec4(col,1.);
      }`));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    groundBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,groundBuffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);
    const a=gl.getAttribLocation(program,'pos');gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
    scenery=gl.createProgram();
    gl.attachShader(scenery,shader(gl.VERTEX_SHADER,`attribute vec3 pos,color;uniform vec2 look;uniform float shift,eye,aspect;varying vec3 tint;varying float dist;
      void main(){float sy=sin(look.x),cy=cos(look.x),sp=sin(look.y),cp=cos(look.y);
        vec3 p=pos-vec3(eye*cy,1.65,shift-eye*sy);
        float x=dot(p,vec3(cy,0.,-sy)),y=dot(p,vec3(-sy*sp,cp,-cy*sp)),z=dot(p,vec3(sy*cp,sp,cy*cp));
        gl_Position=vec4(x/.66,y*aspect/.66,(z*40.05-4.)/39.95,z);tint=color;dist=length(p.xz);}`));
    gl.attachShader(scenery,shader(gl.FRAGMENT_SHADER,`precision mediump float;varying vec3 tint;varying float dist;
      void main(){gl_FragColor=vec4(mix(tint,vec3(.73,.79,.76),smoothstep(8.,25.,dist)),1.);}`));
    gl.linkProgram(scenery);if(!gl.getProgramParameter(scenery,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(scenery));
    sceneryBuffer=gl.createBuffer();
    buildBody();
    companionProgram=gl.createProgram();
    gl.attachShader(companionProgram,shader(gl.VERTEX_SHADER,`attribute vec3 pos;attribute vec2 uv;uniform vec2 look;uniform float eye,aspect;varying vec2 tex;
      void main(){float sy=sin(look.x),cy=cos(look.x),sp=sin(look.y),cp=cos(look.y);
        vec3 p=pos-vec3(eye*cy,1.65,-eye*sy);
        float x=dot(p,vec3(cy,0.,-sy)),y=dot(p,vec3(-sy*sp,cp,-cy*sp)),z=dot(p,vec3(sy*cp,sp,cy*cp));
        gl_Position=vec4(x/.66,y*aspect/.66,(z*40.05-4.)/39.95,z);tex=uv;}`));
    gl.attachShader(companionProgram,shader(gl.FRAGMENT_SHADER,`precision mediump float;uniform sampler2D image;varying vec2 tex;
      void main(){vec4 c=texture2D(image,tex);if(c.a<.05)discard;gl_FragColor=c;}`));
    gl.linkProgram(companionProgram);if(!gl.getProgramParameter(companionProgram,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(companionProgram));
    companionBuffer=gl.createBuffer();companionTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,companionTexture);
    for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,gl.NEAREST],[gl.TEXTURE_MAG_FILTER,gl.NEAREST],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);
    return true;
  }
  window.DroomPark = {
    init,
    setCompanion(source){companionSource=source;},
    reset(){distance=0;heading=null;yaw=0;pitch=0;stamp=-Infinity;walking=false;segment=null;seed=Math.random()*10000;},
    head(h,p,now=performance.now()){
      if(!Number.isFinite(h)||!Number.isFinite(p))return;
      if(heading===null)heading=h;
      yaw=Math.atan2(Math.sin(h-heading),Math.cos(h-heading));pitch=Math.max(-maxDown,Math.min(Math.PI/2,p));stamp=now;
    },
    update(dt,now=performance.now()){
      walking=!document.hidden&&now-stamp<350&&aligned();
      if(walking)distance+=Math.min(.05,Math.max(0,dt))*1.1;
      return walking;
    },
    draw(ctx,w,h){
      const ew=Math.floor(w/2);if(canvas.width!==ew||canvas.height!==h){canvas.width=ew;canvas.height=h;}gl.viewport(0,0,ew,h);
      if(segment!==Math.floor(distance/4))buildScenery(Math.floor(distance/4));
      gl.useProgram(program);
      gl.uniform2f(gl.getUniformLocation(program,'look'),yaw,pitch);
      gl.uniform1f(gl.getUniformLocation(program,'scroll'),distance%600);
      gl.uniform1f(gl.getUniformLocation(program,'aspect'),ew/h);
      for(const eye of [-1,1]){
        gl.useProgram(program);gl.disable(gl.DEPTH_TEST);
        gl.bindBuffer(gl.ARRAY_BUFFER,groundBuffer);
        const a=gl.getAttribLocation(program,'pos');gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
        gl.uniform1f(gl.getUniformLocation(program,'eye'),eye*.032);gl.drawArrays(gl.TRIANGLES,0,6);
        gl.useProgram(scenery);gl.enable(gl.DEPTH_TEST);gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.uniform2f(gl.getUniformLocation(scenery,'look'),yaw,pitch);
        gl.uniform1f(gl.getUniformLocation(scenery,'shift'),distance-segment*4);
        gl.uniform1f(gl.getUniformLocation(scenery,'aspect'),ew/h);
        gl.uniform1f(gl.getUniformLocation(scenery,'eye'),eye*.032);
        gl.bindBuffer(gl.ARRAY_BUFFER,sceneryBuffer);
        for(const [name,offset] of [['pos',0],['color',12]]){const a=gl.getAttribLocation(scenery,name);gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,3,gl.FLOAT,false,24,offset);}
        gl.drawArrays(gl.TRIANGLES,0,sceneryCount);
        // Always draw the same body at the same origin with the same depth buffer.
        // Only the look rotation changes: no angle-triggered reveal or forward head shift.
        gl.uniform1f(gl.getUniformLocation(scenery,'shift'),0);
        gl.bindBuffer(gl.ARRAY_BUFFER,bodyBuffer);
        for(const [name,offset] of [['pos',0],['color',12]]){const a=gl.getAttribLocation(scenery,name);gl.vertexAttribPointer(a,3,gl.FLOAT,false,24,offset);}
        gl.drawArrays(gl.TRIANGLES,0,bodyCount);
        drawCompanion(eye,ew/h);
        const left=eye<0?0:ew;ctx.drawImage(canvas,left,0,ew,h);
        // Direction marker at optical infinity: identical placement in both eyes.
        const t=target(),scale=ew/1.32,cx=left+ew/2,cy=h/2;
        ctx.save();ctx.beginPath();ctx.rect(left,0,ew,h);ctx.clip();
        ctx.lineWidth=Math.max(1.5,ew/350);ctx.strokeStyle=walking?'#b8ffc4':'#ffffff';ctx.shadowColor='#243c30';ctx.shadowBlur=3;
        if(t.z>0){ctx.beginPath();ctx.arc(cx+t.x*scale,cy-t.y*scale,Math.tan(limit)*scale,0,Math.PI*2);ctx.stroke();}
        const cross=Math.max(3,ew*.007);ctx.beginPath();ctx.moveTo(cx-cross,cy);ctx.lineTo(cx+cross,cy);ctx.moveTo(cx,cy-cross);ctx.lineTo(cx,cy+cross);ctx.stroke();ctx.restore();
        drawAngles(ctx,left,ew,h);
      }
    },
    state(){return {distance,yaw,pitch,walking,companion:{...companionPosition,frame:walking?Math.floor(distance/.65*8)%8:0,ready:!!companionImage}};}
  };
})();
