import { render } from 'preact'
import { App } from './App'
import { keepPresence } from './presence'
import { sessionPage } from './sessionPage'
import './styles.css'

const page = sessionPage(new URL(location.href))

keepPresence(page.root)
render(<App page={page} />, document.body)
