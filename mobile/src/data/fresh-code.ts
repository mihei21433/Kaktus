/**
 * Личный код входа, только что выданный сервером. Держим в памяти до показа на экране «Ваш код входа»,
 * не в адресе страницы: в веб-версии адрес попадает в историю браузера.
 */
let fresh: string | null = null;
export const setFreshCode = (c: string | null) => {
  fresh = c;
};
/** Код остаётся в памяти, пока человек не подтвердит «сохранил»: экран может открыться повторно. */
export const peekFreshCode = () => fresh;
export const clearFreshCode = () => {
  fresh = null;
};
