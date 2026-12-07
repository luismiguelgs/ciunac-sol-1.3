import { expect, type Page } from '@playwright/test'

export async function selectBirthDate(page: Page) {
  const trigger = page.getByLabel('Fecha de nacimiento', { exact: true })
  await trigger.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox', { name: 'Año' }).click()
  await page.getByRole('option', { name: '2000', exact: true }).click()
  await dialog.getByRole('combobox', { name: 'Mes' }).click()
  await page.getByRole('option', { name: 'Febrero', exact: true }).click()
  await expect(trigger).toHaveText('Seleccionar fecha')
  await dialog.getByRole('button', { name: /29 de febrero de 2000/i }).click()
  await page.keyboard.press('Escape')
  await expect(trigger).toHaveText('29/02/2000')
}
