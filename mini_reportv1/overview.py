# usage: python overview.py [so_anh_them]
import sys, matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch
n_img = sys.argv[1] if len(sys.argv) > 1 else None
fmt = lambda n: f'{int(n):,}'.replace(',', ' ')
cards = [
    ('#4a76a8', '+' + fmt(n_img) if n_img else '+ ?', 'ảnh',
     f'1 000 → {fmt(1000 + int(n_img))} ảnh, nguồn BMD-45' if n_img else 'chưa có số ảnh của bộ mới'),
    ('#f28522', '+' + fmt(367091), 'box', '5 lớp: 2 871 → 369 962 box'),
    ('#57a04a', '+5', 'lớp được tăng cường', 'car, motorcycle, bus, truck, bicycle'),
]
fig = plt.figure(figsize=(12, 4.2))
fig.suptitle('Dữ liệu tăng cường cho job #1 — task #43 (easies_v1)', fontsize=16, y=0.95)
for i, (col, big, unit, sub) in enumerate(cards):
    ax = fig.add_axes([0.025 + i * 0.328, 0.08, 0.30, 0.74]); ax.axis('off')
    ax.set_xlim(0, 1); ax.set_ylim(0, 1)
    ax.add_patch(FancyBboxPatch((0.02, 0.02), 0.96, 0.96, boxstyle='round,pad=0,rounding_size=0.06',
                                fill=False, edgecolor=col, linewidth=3.5, transform=ax.transAxes))
    ax.text(0.5, 0.66, big, ha='center', va='center', fontsize=40, fontweight='bold', color=col)
    ax.text(0.5, 0.36, unit, ha='center', va='center', fontsize=20, color='#333333')
    ax.text(0.5, 0.14, sub, ha='center', va='center', fontsize=11.5, color='#666666')
fig.savefig('/home/duongnt/codes/label_anything/mini_reportv1/images/overview_augmented.png', dpi=100, facecolor='white')
