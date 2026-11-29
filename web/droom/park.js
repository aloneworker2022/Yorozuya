// Metres: player stays at the origin; only the ground pattern scrolls backwards.
// Repeat the material every 600m so rebasing never changes a visible tile or grass patch.
(function () {
  const canvas = document.createElement('canvas');
  let gl, program, distance = 0, heading = null, yaw = 0, pitch = 0, stamp = -Infinity;
  const limit = 2 * Math.PI / 180;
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
          if(d<10.){
            if(abs(p.x)<1.2){
              vec2 tile=vec2(p.x/.4,(p.y+mod(floor(p.x/.4),2.)*.3)/.6);
              vec2 f=fract(tile);float joint=step(.025,min(min(f.x,1.-f.x),min(f.y,1.-f.y)));
              col=mix(vec3(.39,.42,.39),vec3(.65,.64,.59)+hash(vec2(floor(tile.x),mod(floor(tile.y),1000.)))*.065,joint);
            }else if(abs(p.x)<1.32){col=vec3(.49,.52,.46);}
            else{float n=hash(vec2(floor(p.x*90.),mod(floor(p.y*90.),54000.)));col=mix(vec3(.22,.36,.16),vec3(.36,.49,.23),n);}
            col=mix(col,fog,smoothstep(3.,10.,d));
          }
        }
        gl_FragColor=vec4(col,1.);
      }`));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);
    const a=gl.getAttribLocation(program,'pos');gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
    return true;
  }
  window.DroomPark = {
    init,
    reset(){distance=0;heading=null;yaw=0;pitch=0;stamp=-Infinity;},
    head(h,p,now=performance.now()){
      if(!Number.isFinite(h)||!Number.isFinite(p))return;
      if(heading===null)heading=h;
      yaw=Math.atan2(Math.sin(h-heading),Math.cos(h-heading));pitch=p;stamp=now;
    },
    update(dt,now=performance.now()){
      const walking=!document.hidden&&now-stamp<350&&Math.abs(yaw)<=limit&&Math.abs(pitch)<=limit;
      if(walking)distance+=Math.min(.05,Math.max(0,dt))*1.1;
      return walking;
    },
    draw(ctx,w,h){
      const ew=Math.floor(w/2);if(canvas.width!==ew||canvas.height!==h){canvas.width=ew;canvas.height=h;}gl.viewport(0,0,ew,h);
      gl.uniform2f(gl.getUniformLocation(program,'look'),yaw,pitch);
      gl.uniform1f(gl.getUniformLocation(program,'scroll'),distance%600);
      gl.uniform1f(gl.getUniformLocation(program,'aspect'),ew/h);
      for(const eye of [-1,1]){gl.uniform1f(gl.getUniformLocation(program,'eye'),eye*.032);gl.drawArrays(gl.TRIANGLES,0,6);ctx.drawImage(canvas,eye<0?0:ew,0,ew,h);}
    },
    state(){return {distance,yaw,pitch};}
  };
})();
