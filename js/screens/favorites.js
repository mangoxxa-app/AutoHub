export default {
  theme: "dark",
  async render() {
    return `
      <h1>Избранное</h1>
      <div class="empty">
        <div class="icon">♡</div>
        <p class="muted">Здесь будут товары, которые вы отметили.</p>
      </div>
    `;
  },
};
