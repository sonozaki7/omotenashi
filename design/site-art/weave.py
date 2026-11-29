# Generates a full-panel linen weave: height map + thread tint map. No tiling, so no visible repeats.
import numpy as np
from PIL import Image
rng = np.random.default_rng(7)

def smooth1d(n, scale, seed):
    r = np.random.default_rng(seed)
    k = max(2, int(n/scale)+2)
    pts = r.normal(0,1,k)
    x = np.linspace(0,k-1,n)
    i = np.floor(x).astype(int); f = x-i
    i2 = np.minimum(i+1,k-1)
    f = f*f*(3-2*f)
    return pts[i]*(1-f)+pts[i2]*f

def weave(threads_x=230, aspect=2.6, p=9):
    W = threads_x*p
    threads_y = int(threads_x*aspect)
    H = threads_y*p
    x = np.arange(W); y = np.arange(H)
    # slight irregular thread spacing
    wx = x + 1.3*smooth1d(W, 60, 1)
    wy = y + 1.3*smooth1d(H, 60, 2)
    ix = np.clip((wx//p).astype(int),0,threads_x-1); fx = (wx%p)/p
    iy = np.clip((wy//p).astype(int),0,threads_y-1); fy = (wy%p)/p
    warp_thick = 1 + 0.16*rng.normal(0,1,threads_x)
    weft_thick = 1 + 0.16*rng.normal(0,1,threads_y)
    warp_tint = rng.normal(0,1,threads_x)*0.5
    weft_tint = rng.normal(0,1,threads_y)*0.5
    # occasional slubs: heavier threads
    for _ in range(14): warp_thick[rng.integers(threads_x)] += rng.uniform(.25,.6)
    for _ in range(46): weft_thick[rng.integers(threads_y)] += rng.uniform(.25,.75)
    px = np.cos(np.pi*(fx-.5)); py = np.cos(np.pi*(fy-.5))
    height = np.zeros((H,W),np.float32); tint = np.zeros((H,W),np.float32)
    # low-frequency modulation along threads
    mod_y = np.stack([smooth1d(H, 900, 100+s) for s in range(6)])
    mod_x = np.stack([smooth1d(W, 700, 200+s) for s in range(6)])
    for r0 in range(0,H,512):
        r1 = min(H,r0+512)
        IY = iy[r0:r1][:,None]; FYp = py[r0:r1][:,None]
        IX = ix[None,:]; FXp = px[None,:]
        warp_top = ((IX+IY)&1)==0
        wp = (FXp**.7)*(0.55+0.45*FYp)*warp_thick[IX]*(1+.10*mod_y[:,r0:r1][IX%6, np.arange(r1-r0)[:,None]])
        wf = (FYp**.7)*(0.55+0.45*FXp)*weft_thick[IY]*(1+.10*mod_x[IY%6, np.arange(W)[None,:]])
        h = np.where(warp_top, wp, wf)
        t = np.where(warp_top, warp_tint[IX], weft_tint[IY])
        height[r0:r1] = h; tint[r0:r1] = t
    height = (height-height.min())/(np.percentile(height,99.8)-height.min())
    tint = 0.5+tint*0.16
    return np.clip(height,0,1), np.clip(tint,0,1)

h,t = weave()
print(h.shape)
Image.fromarray((h*255).astype(np.uint8)).save("tex/weave_h.png")
Image.fromarray((t*255).astype(np.uint8)).save("tex/weave_t.png")
Image.fromarray((h[:900,:900]*255).astype(np.uint8)).save("out/weave_preview.png")
