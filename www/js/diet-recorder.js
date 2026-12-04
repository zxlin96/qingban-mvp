// diet-recorder.js
// 饮食记录器 — 处理拍照上传、图片转码

const isLongImage = (width, height) => height >= 1000 && height / width >= 2.75;

export class DietRecorder {
  constructor() {
    this.maxImageSize = 800; // 最大宽度/高度
  }

  // 从 File 对象加载图片并转为 base64
  async processImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          // 压缩图片
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');

          let { width, height } = img;
          const long = isLongImage(width, height);
          const maxWidth = long ? 960 : this.maxImageSize;
          const maxHeight = long ? 4000 : this.maxImageSize;
          if (width > maxWidth || height > maxHeight) {
            const ratio = Math.min(maxWidth / width, maxHeight / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }

          canvas.width = width;
          canvas.height = height;
          ctx.drawImage(img, 0, 0, width, height);

          const base64 = canvas.toDataURL('image/jpeg', long ? 0.84 : 0.7);
          resolve(base64);
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  static async splitForRecognition(url) {
    if (typeof Image === 'undefined' || typeof document === 'undefined') return [url];
    const image = new Image();
    image.src = url;
    try { await image.decode(); } catch { return [url]; }
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!isLongImage(width, height)) return [url];
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return [url];
    const slice = Math.max(Math.ceil(height / 3.5), Math.round(width * 1.5));
    const count = Math.ceil((height - slice) / (slice * 0.85)) + 1;
    canvas.width = width;
    canvas.height = slice;
    return Array.from({ length: count }, (_, index) => {
      const top = Math.round((height - slice) * index / (count - 1));
      context.drawImage(image, 0, top, width, slice, 0, 0, width, slice);
      return canvas.toDataURL('image/jpeg', 0.84);
    });
  }

  // 从 URL 获取示例图片
  async loadSampleImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        let { width, height } = img;
        if (width > this.maxImageSize || height > this.maxImageSize) {
          const ratio = Math.min(this.maxImageSize / width, this.maxImageSize / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = reject;
      img.src = url;
    });
  }
}
