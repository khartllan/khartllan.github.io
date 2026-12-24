#version 300 es
precision highp float;

in vec2 local;
out vec4 color;
uniform float body;       // 0 planet, 1 moon, 2 survey globe
uniform float spin;
uniform float hazeOffset;
uniform float transition;
uniform float radius;
uniform sampler2D surface;
uniform sampler2D water;
uniform sampler2D vapor;
uniform sampler2D incoming;

const float tau = 6.283185307;
const vec3 lightDir = vec3(-0.846, 0.477, -0.237);
const vec2 roll = vec2(.996802, .079915);
const vec2 tilt = vec2(.986907, .161295);

// Inverse orthographic ray intersection, including camera elevation and roll.
vec2 geographic(vec3 n) {
  vec2 q=vec2(dot(n.xy,roll),dot(n.xy,vec2(-roll.y,roll.x)));
  float y=dot(vec2(q.y,n.z),tilt);
  float z=dot(vec2(-q.y,n.z),tilt.yx);
  return vec2(.5+(atan(q.x,z)-spin)/tau,.5-asin(clamp(y,-1.,1.))/3.14159265);
}

void main() {
  float d=length(local);
  float border=(1.-d)*radius;
  bool world=body<.5;
  bool preview=body>1.5;
  if(border < -.8 && !world) discard;
  vec3 n=vec3(local,sqrt(max(0.,1.-d*d)));
  float mu=dot(n,lightDir);
  float cover=smoothstep(-.64,.64,border);
  float glow=smoothstep(-.34,.79,mu);
  vec3 air=mix(vec3(.10,.26,.45),vec3(.29,.73,1.),glow);
  air=mix(air,vec3(1.,.92,.74),smoothstep(.76,1.,mu)*.68);
  float alt=max(0.,d-1.);
  float scatter=(.51*exp(-alt*107.)+.27*exp(-alt*24.)+.11*exp(-alt*8.))*(.27+glow*.83);
  if (border < -.8) {
    color=vec4(air,scatter);
    return;
  }
  vec2 uv=geographic(n);
  // Use local longitude differences to avoid mip seams at the antimeridian.
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  dx.x-=floor(dx.x+.5);dy.x-=floor(dy.x+.5);
  vec3 albedo=textureGrad(surface,uv,dx,dy).rgb;
  vec3 lit;
  if (preview) {
    vec3 map=mix(albedo,textureGrad(incoming,uv,dx,dy).rgb,transition);
    float shore=textureGrad(water,uv,dx,dy).r;
    // All atlas layers use the same neutral blue ocean in this view.
    lit=mix(map,vec3(.067,.174,.23),shore*(1.-smoothstep(.0,.25,abs(map.r-.737)+abs(map.g-.867)+abs(map.b-.894))));
    vec2 coord=uv*vec2(12.,6.);
    vec2 grid=abs(fract(coord+.5)-.5)/max((abs(dx)+abs(dy))*vec2(12.,6.),vec2(.0001));
    float lines=1.-smoothstep(.0,.85,min(grid.x,grid.y));
    lit=mix(lit,vec3(.74,.90,.98),.2*lines);
    lit*=.74+.30*n.z;
    lit+=vec3(.23,.47,.55)*pow(1.-n.z,3.);
  } else if (!world) {
    float day=smoothstep(-.09,.18,mu);
    vec3 reflected=vec3(.07,.102,.15)+vec3(.05,.072,.12)*(1.-n.z);
    lit=albedo*mix(reflected,vec3(1.22,1.18,1.11)*pow(max(.018,mu),.49),day);
    lit+=vec3(.04,.052,.068)*pow(1.-n.z,4.);
  } else {
    float sea=textureGrad(water,uv,dx,dy).r;
    vec2 cloudUV=uv+vec2(hazeOffset,0.);
    float cloud=textureGrad(vapor,cloudUV,dx,dy).r;
    float shadow=textureGrad(vapor,cloudUV-vec2(.001,.0008),dx,dy).r;
    float day=smoothstep(-.105,.19,mu);
    float diffuse=pow(max(.0,mu),.52);
    float rim=1.-n.z;
    vec3 dusk=vec3(.092,.131,.198);
    vec3 sun=vec3(1.34,1.275,1.16)*diffuse+vec3(.10,.136,.178);
    vec3 ground=albedo*mix(dusk,sun,day)*(1.-.29*shadow*day);
    float specular=max(0.,dot(n,normalize(lightDir+vec3(0,0,1))));
    ground+=vec3(1.,.90,.66)*sea*day*(.37*pow(specular,104.)+.24*pow(specular,27.));
    vec3 clouds=mix(vec3(.041,.07,.104),vec3(1.26,1.23,1.18)*(.24+.82*diffuse),smoothstep(-.07,.16,mu));
    lit=mix(ground,clouds,cloud*.85);
    lit+=vec3(.004,.021,.049)+vec3(.01,.063,.137)*day;
    lit=mix(lit,vec3(.21,.54,.86),(.154+.54*day)*pow(rim,1.9));
    lit+=air*pow(rim,4.5)*(.32+.68*glow);
    lit+=vec3(.34,.27,.14)*exp(-abs(mu-.012)*11.)*(.15+.48*rim);
  }
  color=vec4(lit,cover+(world ? scatter*(1.-cover) : 0.));
}
