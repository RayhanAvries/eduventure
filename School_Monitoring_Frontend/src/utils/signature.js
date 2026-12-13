/**
 * Utilitas tanda tangan kepala sekolah.
 *
 * Gambar dikecilkan di peramban (±700 px) sebelum dikirim agar hemat
 * penyimpanan dan cepat dimuat pada surat PDF.
 */
export function shrinkSignature(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Berkas bukan gambar yang valid.'));
      image.onload = () => {
        const maxWidth = 700;
        const scale = Math.min(1, maxWidth / image.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default { shrinkSignature };
