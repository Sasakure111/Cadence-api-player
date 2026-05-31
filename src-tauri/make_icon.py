"""生成 app 图标源图（1024x1024 PNG），随后用 `tauri icon` 派生整套图标。

配色沿用前端品牌色：mint #7bd88f → sky #75b8ff 的对角渐变圆角方块，
上面叠一个深色八分音符。一次性脚本，生成 app-icon.png 后即可删。
"""
from PIL import Image, ImageDraw

SIZE = 1024
MINT = (123, 216, 143)   # #7bd88f
SKY = (117, 184, 255)    # #75b8ff
DARK = (16, 18, 20)      # #101214
RADIUS = 224


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


# 对角渐变背景（135°：左上 mint → 右下 sky）。
bg = Image.new("RGB", (SIZE, SIZE))
px = bg.load()
for y in range(SIZE):
    for x in range(SIZE):
        t = (x + y) / (2 * (SIZE - 1))
        px[x, y] = lerp(MINT, SKY, t)

# 圆角方块遮罩。
mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, SIZE - 1, SIZE - 1], radius=RADIUS, fill=255)

icon = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
icon.paste(bg, (0, 0), mask)

draw = ImageDraw.Draw(icon)

# 八分音符：符头（椭圆）+ 符干（圆角竖条）+ 符尾（旗）。
stem_x = 560
stem_top = 300
stem_bottom = 690
stem_w = 46
draw.rounded_rectangle(
    [stem_x, stem_top, stem_x + stem_w, stem_bottom], radius=stem_w // 2, fill=DARK
)
# 符头（略扁的椭圆，放在符干左下）。
head_w, head_h = 210, 156
hx, hy = stem_x - head_w + stem_w, stem_bottom - head_h // 2
draw.ellipse([hx, hy, hx + head_w, hy + head_h], fill=DARK)
# 符尾旗（从符干顶端向右下的实心曲块）。
draw.polygon(
    [
        (stem_x + stem_w, stem_top),
        (stem_x + stem_w + 150, stem_top + 96),
        (stem_x + stem_w + 132, stem_top + 232),
        (stem_x + stem_w, stem_top + 150),
    ],
    fill=DARK,
)

out = "app-icon.png"
icon.save(out)
print("wrote", out, icon.size)
