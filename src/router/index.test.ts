// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ReactiveEngine } from '../index'
import { domEffect, h, mount, type MountResult } from '../dom/index'
import { createRouter, useRouter, RouterView, Link, type ReactiveRouter } from './index'

describe('@pravosleva/reactive-engine/router', () => {
  let engine: ReactiveEngine
  let container: HTMLElement
  let activeMount: MountResult | null = null
  let activeRouter: ReactiveRouter | null = null

  beforeEach(() => {
    engine = new ReactiveEngine()
    container = document.createElement('div')
    document.body.appendChild(container)
    window.history.replaceState(null, '', '/')
    window.location.hash = ''
  })

  afterEach(() => {
    activeMount?.unmount()
    activeMount = null
    activeRouter?.destroy()
    activeRouter = null
    container.remove()
  })

  it('должен матчить статические и параметризованные маршруты, а также парсить query-параметры (history mode)', () => {
    activeRouter = createRouter({
      engine,
      mode: 'history',
      routes: [
        { path: '/', component: () => h('div', null, 'Home Page') },
        { path: '/flight/:hex', component: () => h('div', null, 'Flight Details') },
      ],
    })

    expect(activeRouter.path.value).toBe('/')
    expect(activeRouter.params.value).toEqual({})

    activeRouter.navigate('/flight/a8304e?tab=telemetry&pinned=1')

    expect(activeRouter.path.value).toBe('/flight/a8304e')
    expect(activeRouter.params.value).toEqual({ hex: 'a8304e' })
    expect(activeRouter.query.value).toEqual({ tab: 'telemetry', pinned: '1' })
    expect(window.location.pathname).toBe('/flight/a8304e')
    expect(window.location.search).toBe('?tab=telemetry&pinned=1')
  })

  it('должен корректно работать в hash-режиме и реагировать на hashchange', () => {
    window.location.hash = '#/radar?zoom=9'

    activeRouter = createRouter({
      engine,
      mode: 'hash',
      routes: [
        { path: '/', component: () => h('div', null, 'Root') },
        { path: '/radar', component: () => h('div', null, 'Radar') },
      ],
    })

    expect(activeRouter.path.value).toBe('/radar')
    expect(activeRouter.query.value).toEqual({ zoom: '9' })

    activeRouter.navigate('/?reset=true')
    expect(activeRouter.path.value).toBe('/')
    expect(activeRouter.query.value).toEqual({ reset: 'true' })
    expect(window.location.hash).toBe('#/?reset=true')

    // Имитация ручной смены хэша в адресной строке браузера
    window.location.hash = '#/radar?zoom=12'
    window.dispatchEvent(new HashChangeEvent('hashchange'))

    expect(activeRouter.path.value).toBe('/radar')
    expect(activeRouter.query.value).toEqual({ zoom: '12' })
  })

  it('должен рендерить компоненты в RouterView и очищать их эффекты при уходе со страницы', () => {
    const counter = engine.signal(0)
    const homeEffectSpy = vi.fn()
    const detailsEffectSpy = vi.fn()

    const HomeView = () => {
      domEffect(() => {
        homeEffectSpy(counter.value)
      })
      return h('section', { class: 'home-view' }, 'Home: ', counter)
    }
    // - OR THIS:
    // const HomeView = () => {
    //   return h(
    //     'section',
    //     { class: 'home-view' },
    //     'Home: ',
    //     () => {
    //       homeEffectSpy(counter.value)
    //       return counter.value
    //     }
    //   )
    // }

    const DetailsView = () => {
      const router = useRouter()
      domEffect(() => {
        detailsEffectSpy(router.params.value.id, counter.value)
      })
      return h('section', { class: 'details-view' }, 'Details #', () => router.params.value.id)
    }
    // - OR THIS:
    // const DetailsView = () => {
    //   const router = useRouter()
    //   return h(
    //     'section',
    //     { class: 'details-view' },
    //     'Details #',
    //     () => {
    //       detailsEffectSpy(router.params.value.id, counter.value)
    //       return `${router.params.value.id} (${counter.value})`
    //     }
    //   )
    // }

    activeRouter = createRouter({
      engine,
      mode: 'history',
      routes: [
        { path: '/', component: HomeView },
        { path: '/item/:id', component: DetailsView },
      ],
    })

    const App = () =>
      h(
        'div',
        null,
        RouterView({ fallback: h('div', { class: 'not-found' }, '404') })
      )

    activeMount = mount(container, App, engine)

    expect(container.querySelector('.home-view')?.textContent).toBe('Home: 0')
    expect(homeEffectSpy).toHaveBeenCalledTimes(1)

    // Переходим на /item/42 — эффекты HomeView должны уничтожиться
    activeRouter.navigate('/item/42')

    expect(container.querySelector('.home-view')).toBeNull()
    expect(container.querySelector('.details-view')?.textContent).toBe('Details #42')
    expect(detailsEffectSpy).toHaveBeenCalledTimes(1)

    // Обновляем сигнал counter — сработать должен только DetailsView, но не размонтированный HomeView
    counter.value = 1
    expect(homeEffectSpy).toHaveBeenCalledTimes(1)
    expect(detailsEffectSpy).toHaveBeenCalledTimes(2)
    expect(detailsEffectSpy).toHaveBeenLastCalledWith('42', 1)

    // Переходим на несуществующий URL — должен отрисоваться fallback
    activeRouter.navigate('/unknown-route')
    expect(container.querySelector('.details-view')).toBeNull()
    expect(container.querySelector('.not-found')?.textContent).toBe('404')
  })

  it('должен обрабатывать клики по Link, обновлять activeClass и пропускать клики с модификаторами', () => {
    activeRouter = createRouter({
      engine,
      mode: 'history',
      routes: [
        { path: '/', component: () => h('div', null, 'Home') },
        { path: '/about', component: () => h('div', null, 'About') },
      ],
    })

    const App = () =>
      h(
        'nav',
        null,
        Link({ to: '/', exact: true, class: 'nav-link', activeClass: 'is-current', children: 'Home' }),
        Link({ to: '/about', class: 'nav-link', activeClass: 'is-current', children: 'About' }),
        RouterView({})
      )

    activeMount = mount(container, App, engine)

    const links = container.querySelectorAll('a.nav-link')
    const homeLink = links[0] as HTMLAnchorElement
    const aboutLink = links[1] as HTMLAnchorElement

    expect(homeLink.className).toBe('nav-link is-current')
    expect(aboutLink.className).toBe('nav-link')

    // Клик с зажатым Ctrl (открытие в новой вкладке) не должен перехватываться роутером
    const ctrlClickEvent = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      button: 0,
    })
    aboutLink.dispatchEvent(ctrlClickEvent)
    expect(activeRouter.path.value).toBe('/')

    // Обычный левый клик переводит роутер и обновляет activeClass
    aboutLink.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    )
    expect(activeRouter.path.value).toBe('/about')
    expect(homeLink.className).toBe('nav-link')
    expect(aboutLink.className).toBe('nav-link is-current')
  })

  it('должен поддерживать beforeEnter guards (отмена перехода и редирект)', () => {
    let isAuthenticated = false

    activeRouter = createRouter({
      engine,
      mode: 'history',
      routes: [
        { path: '/', component: () => h('div', null, 'Public') },
        { path: '/login', component: () => h('div', null, 'Login') },
        {
          path: '/admin',
          beforeEnter: () => (isAuthenticated ? true : '/login'),
          component: () => h('div', null, 'Admin Panel'),
        },
        {
          path: '/locked',
          beforeEnter: () => false,
          component: () => h('div', null, 'Locked'),
        },
      ],
    })

    // Попытка перейти на /locked блокируется (возврат false)
    activeRouter.navigate('/locked')
    expect(activeRouter.path.value).toBe('/')

    // Попытка перейти на /admin без авторизации делает редирект на /login
    activeRouter.navigate('/admin')
    expect(activeRouter.path.value).toBe('/login')

    // После авторизации переход на /admin разрешён
    isAuthenticated = true
    activeRouter.navigate('/admin')
    expect(activeRouter.path.value).toBe('/admin')
  })
})
